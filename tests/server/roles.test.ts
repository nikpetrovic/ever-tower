import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { createCollector } from '../../src/server/collector.ts'
import type { Config } from '../../src/server/config.ts'
import { buildServer } from '../../src/server/http.ts'
import { createOutbox } from '../../src/server/outbox.ts'
import { openStore } from '../../src/server/store.ts'
import type { Person, Role, TowerState } from '../../src/shared/types.ts'
import { testConfig } from '../config.ts'

const AUDITORS = ['security auditor', 'performance auditor', 'code quality auditor', 'test auditor', 'accessibility auditor']

let config: Config, app: ReturnType<typeof buildServer>, root: string
const call = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object) => app.inject({ method, url, payload, headers: { host: 'localhost:4317' } })
const state = async () => (await call('GET', '/api/state')).json<TowerState>()
const roles = async () => (await state()).roles
const start = async () => {
  const store = openStore(join(config.dataDir, 'tower.db'), config)
  const agents = [{ sessionId: 'b', name: 'Book', pid: 1, status: 'idle', cwd: join(root, 'book') }]
  const collector = createCollector({ config, store, listAgents: async () => JSON.stringify(agents) })
  app = buildServer({ config, store, collector, outbox: createOutbox({ store, courier: async () => ({ ok: true, msgId: 'm', exact: true }), states: collector.states, onChange: collector.outgoingChanged }) })
  collector.tick()
  await collector.refreshStates()
  return store
}
const add = async (role: string, photo = '/faces/emma.jpg') => (await call('POST', '/api/people', { sessionId: 'b', name: 'Emma Book', role, photo })).json<Person>()

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'tower-'))
  config = { ...testConfig, claudeDir: join(root, '.claude'), dataDir: join(root, 'data') }
  mkdirSync(join(root, '.claude/projects'), { recursive: true })
  await start()
})

describe('roles', () => {
  it('are there from the start with a description, also those from the settings file', async () => {
    const all = await roles()
    expect(all.map((r) => r.name)).toEqual(['worker', 'liaison', 'researcher', 'writer', 'reviewer', ...AUDITORS])
    expect(all.every((r) => r.description.length > 20)).toBe(true)
    config = { ...config, people: [...config.people, { ...config.people[0]!, id: 'x', role: 'tester', agent: 'tester' }] }
    await start()
    expect((await roles()).at(-1)).toMatchObject({ name: 'tester', description: '' })
  })
  it('can be added, changed and deleted, and stay after a restart', async () => {
    const created = await call('POST', '/api/roles', { name: ' Editor ', description: 'Corrects texts.' })
    expect(created.statusCode).toBe(201)
    const { id } = created.json<Role>()
    await call('PATCH', `/api/roles/${id}`, { name: 'editor', description: 'Corrects all texts.' })
    await start()
    expect((await roles()).at(-1)).toEqual({ id, name: 'editor', description: 'Corrects all texts.' })
    expect((await call('DELETE', `/api/roles/${id}`)).statusCode).toBe(204)
    expect(await roles()).toHaveLength(10)
  })
  it('that are new in EverTower join an older list, without changing what the user did', async () => {
    // A list from before the auditors: one role edited, one deleted, one of the user's own.
    const db = new DatabaseSync(join(config.dataDir, 'tower.db'))
    db.exec(`DROP TABLE offered_roles; DELETE FROM roles WHERE name LIKE '%auditor' OR id = 'writer';
      UPDATE roles SET description = 'Mine.' WHERE id = 'worker'; INSERT INTO roles VALUES ('own', 'Security Auditor', 'My own.')`)
    db.close()
    await start()
    const all = await roles()
    expect(all.map((r) => r.name)).toEqual(['worker', 'liaison', 'researcher', 'reviewer', 'Security Auditor', ...AUDITORS.slice(1)])
    expect([all[0]!.description, all[4]!.description]).toEqual(['Mine.', 'My own.'])
  })
  it('that were deleted stay deleted', async () => {
    await call('DELETE', '/api/roles/test-auditor')
    await start()
    expect((await roles()).map((r) => r.id)).not.toContain('test-auditor')
  })
  it('need a name of their own', async () => {
    expect((await call('POST', '/api/roles', { name: 'Worker', description: '' })).statusCode).toBe(409)
    expect((await call('POST', '/api/roles', { name: ' ', description: '' })).statusCode).toBe(400)
    expect((await call('PATCH', '/api/roles/writer', { name: 'reviewer', description: '' })).statusCode).toBe(409)
    expect((await call('PATCH', '/api/roles/none', { name: 'x', description: '' })).statusCode).toBe(404)
  })
  it('that EverTower treats specially keep their names', async () => {
    expect((await call('PATCH', '/api/roles/worker', { name: 'builder', description: 'x' })).statusCode).toBe(400)
    expect((await call('PATCH', '/api/roles/worker', { name: 'worker', description: 'Builds.' })).statusCode).toBe(200)
    expect((await roles())[0]).toMatchObject({ description: 'Builds.' })
    expect((await call('DELETE', '/api/roles/liaison')).statusCode).toBe(400)
  })
  it('take their people along when renamed, and can’t be deleted while someone has them', async () => {
    const emma = await add('writer')
    await call('PATCH', '/api/roles/writer', { name: 'author', description: 'Writes.' })
    expect((await state()).people.at(-1)).toMatchObject({ id: emma.id, role: 'author' })
    expect((await call('DELETE', '/api/roles/writer')).json()).toMatchObject({ message: expect.stringMatching(/Emma Book/) })
  })
  it('can be given to someone who was added', async () => {
    const emma = await add('writer')
    expect((await call('PATCH', `/api/people/${emma.id}`, { role: 'liaison' })).json()).toMatchObject({ role: 'liaison' })
    const { conversations } = await state()
    const members = (id: string) => conversations.find((c) => c.id === id)!.members
    expect([members('liaisons').includes(emma.id), members('updates').includes(emma.id)]).toEqual([true, false])
    expect((await call('PATCH', `/api/people/${emma.id}`, { role: 'worker' })).statusCode).toBe(400)
    expect((await call('PATCH', `/api/people/${emma.id}`, { role: 'pilot' })).statusCode).toBe(400)
    expect((await call('PATCH', '/api/people/news-worker', { role: 'writer' })).statusCode).toBe(400)
  })
  it('have to exist before someone gets them', async () => {
    expect((await call('POST', '/api/people', { sessionId: 'b', name: 'E', role: 'pilot', photo: '/faces/emma.jpg' })).statusCode).toBe(400)
  })
})
