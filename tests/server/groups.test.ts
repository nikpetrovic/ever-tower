import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, expect, it } from 'vitest'
import { connectionsText, groupStates, saveAgreements } from '../../src/server/groups.ts'
import { buildServer } from '../../src/server/http.ts'
import { openStore } from '../../src/server/store.ts'
import type { Store } from '../../src/server/store.ts'
import { groupPlace, projectAgreementIn } from '../../src/shared/groups.ts'
import type { Group } from '../../src/shared/groups.ts'
import { SHARED_LIAISON } from '../../src/shared/roles.ts'
import type { Item, PersonState } from '../../src/shared/types.ts'
import { testConfig } from '../config.ts'

let store: Store, app: ReturnType<typeof buildServer>, states: PersonState[], dataDir: string
const call = (method: 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) => app.inject({ method, url, payload, headers: { host: 'localhost:4317' } })
const PROJECTS = ['ever-news', 'ever-admin']
const connect = async (o: object = {}) => (await call('POST', '/api/groups', { name: 'API', projects: PROJECTS, ...o })).json<Group>()
const worker = () => store.people().find((p) => p.id === 'news-worker')!
const addLiaison = (g: Group) => store.saveAdded({ id: 'vera', path: join(dataDir, 'groups', g.id), agent: 'tower-shared-liaison', tool: 'claude', repo: groupPlace(g.id), role: SHARED_LIAISON, name: 'Vera', photo: '/x.jpg', sessions: [] })
const said = (personId: string, at: string, text: string): Item => ({ id: at, kind: 'closing', via: 'closing', at, dateOnly: false, from: { type: 'person', personId }, to: { type: 'you' }, text, summary: null, delivery: null, edited: false, forYou: null, outgoing: null })
const block = (text: string) => `Here it is.\n\n\`\`\`project-agreement\n${text}\n\`\`\``

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'groups-'))
  const config = { ...testConfig, dataDir }
  store = openStore(':memory:', config)
  states = []
  app = buildServer({ config, store, collector: { states: () => states, running: () => [], rolesWithFiles: () => [], items: () => [], warnings: () => [], subscribe: () => () => {} }, outbox: {} } as never)
})

it('connects at least two known projects under a name of their own', async () => {
  expect((await call('POST', '/api/groups', { name: 'API', projects: ['ever-news', 'ever-news'] })).statusCode).toBe(400)
  expect((await call('POST', '/api/groups', { name: 'API', projects: ['ever-news', 'nowhere'] })).statusCode).toBe(400)
  await connect()
  expect((await call('POST', '/api/groups', { name: 'api', projects: PROJECTS })).statusCode).toBe(400)
  expect(groupStates(store)).toMatchObject([{ name: 'API', projects: PROJECTS, agreement: null }])
})
it('tells only the workers of connected projects where the others are', async () => {
  expect(connectionsText(store, worker())).toBeUndefined()
  const g = await connect()
  expect(connectionsText(store, worker())).toContain('- ever-admin, in the folder')
  expect(connectionsText(store, store.people().find((p) => p.role === 'liaison')!)).toBeUndefined()
  await call('DELETE', `/api/groups/${g.id}`)
  expect(connectionsText(store, worker())).toBeUndefined()
})
it('saves the agreement of its shared liaison, and keeps the one before', async () => {
  const g = await connect()
  addLiaison(g)
  saveAgreements(store, [said('vera', '2026-12-30T12:00:00.000Z', block('One')), said('news-worker', '2026-12-30T12:30:00.000Z', block('Not mine to write'))])
  saveAgreements(store, [said('vera', '2026-12-30T13:00:00.000Z', block('Two'))])
  saveAgreements(store, [said('vera', '2026-12-30T12:00:00.000Z', block('One'))])
  const read = (file: string) => readFileSync(join(dataDir, 'groups', g.id, file), 'utf8')
  expect([read('agreement.md'), read('agreement.previous.md')]).toEqual(['Two\n', 'One\n'])
  expect(groupStates(store)[0]!.agreement!.text).toBe('Two')
  expect(connectionsText(store, worker())).toContain('agreement.md')
})
it('keeps the projects while its liaison runs, and the group while there is one', async () => {
  const g = await connect()
  addLiaison(g)
  states = [{ personId: 'vera', status: 'idle', sessions: ['Vera'] }]
  const other = testConfig.repos.map((r) => r.name).find((r) => !PROJECTS.includes(r))
  if (other) expect((await call('PUT', `/api/groups/${g.id}`, { name: 'API', projects: [...PROJECTS, other] })).statusCode).toBe(409)
  expect((await call('PUT', `/api/groups/${g.id}`, { name: 'New name', projects: PROJECTS })).statusCode).toBe(204)
  expect(store.groups()).toMatchObject([{ name: 'New name', at: g.at }])
  expect((await call('DELETE', `/api/groups/${g.id}`)).statusCode).toBe(409)
  expect((await call('PUT', '/api/groups/gone', { name: 'A', projects: PROJECTS })).statusCode).toBe(404)
})
it('reads the last agreement in an answer', () => {
  expect(projectAgreementIn(`${block('One')}\n${block('Two')}`)).toBe('Two')
  expect(projectAgreementIn('```project-agreement\nnot finished')).toBeNull()
})
