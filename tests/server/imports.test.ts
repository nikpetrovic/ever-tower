import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { FastifyInstance } from 'fastify'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createAdviser } from '../../src/server/advice.ts'
import { createCollector } from '../../src/server/collector.ts'
import { buildServer } from '../../src/server/http.ts'
import { checkImport } from '../../src/server/importFile.ts'
import { createImportFolder } from '../../src/server/importFolder.ts'
import type { ImportFolder } from '../../src/server/importFolder.ts'
import { openStore } from '../../src/server/store.ts'
import type { Store } from '../../src/server/store.ts'
import { EXAMPLE } from '../../src/shared/imports.ts'
import type { RoleContent, RoleDetails } from '../../src/shared/imports.ts'
import type { TowerEvent, TowerState } from '../../src/shared/types.ts'
import { testConfig } from '../config.ts'

const REPO = resolve(import.meta.dirname, '../..')
const ID = '7f3f8f0e-3c55-4b52-9d7e-0a4a8a3f6d11'
let root: string, store: Store, app: FastifyInstance, imports: ImportFolder
const think = vi.fn(async (_tool: string, _instructions: string, _input: string): Promise<string | null> => null)
const own = () => join(root, 'own')
const folder = () => join(root, 'data/workflows')
const call = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) => app.inject({ method, url, headers: { host: 'localhost:4317' }, ...(payload && { payload }) })
const scout: RoleContent = { name: 'price scout', description: 'Finds prices', instructions: 'Find them.', tools: ['Read', 'WebSearch'] }
const save = (create: object[], replace: object[] = []) => call('POST', '/api/imports/roles', { create, replace })
const idOf = async (name: string) => (await call('GET', '/api/state')).json<TowerState>().roles.find((r) => r.name === name)!.id
const details = async (name: string) => (await call('GET', `/api/roles/${await idOf(name)}/details`)).json<RoleDetails>()
const workflow = (id = ID) => store.saveWorkflow({ id, repo: 'ever-news', name: 'Prices', isDefault: true, steps: [{ id: ID, role: 'price scout', task: 'Find', when: { every: 1 }, then: 'next' }, { id: ID, role: 'reviewer', task: 'Check', when: 'daily', then: 'you' }] }, '2026-12-30T10:00:00.000Z')

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'imports-')))
  mkdirSync(join(root, '.claude/agents'), { recursive: true })
  mkdirSync(own())
  symlinkSync(join(REPO, 'roles'), join(root, '.claude/agents/ever-tower'))
  symlinkSync(own(), join(root, '.claude/agents/ever-tower-own'))
  const config = { ...testConfig, claudeDir: join(root, '.claude'), dataDir: join(root, 'data'), rolesDir: own() }
  store = openStore(join(root, 'data/tower.db'), config)
  think.mockReset()
  think.mockResolvedValue(null)
  const adviser = createAdviser({ think, isThere: (tool) => tool !== 'copilot' })
  imports = createImportFolder({ dir: folder(), store, ai: adviser.ai })
  const collector = createCollector({ config, store, listAgents: async () => '[]' })
  app = buildServer({ config, store, collector, outbox: {}, imports, adviser } as never)
  imports.start()
})
afterEach(async () => { imports.stop(); await app.close(); store.close(); rmSync(root, { recursive: true }) })

it('shows a new file by itself, then that it is in use, and later that it has changed', () => {
  const events: TowerEvent[] = []
  imports.subscribe((e) => events.push(e))
  writeFileSync(join(folder(), 'prices.md'), EXAMPLE)
  writeFileSync(join(folder(), 'broken.md'), 'half')
  symlinkSync(join(REPO, 'README.md'), join(folder(), 'link.md'))
  imports.look()
  imports.look()
  expect(events).toHaveLength(1)
  expect(imports.state().files).toMatchObject([{ file: 'broken.md', problem: expect.stringContaining('begin with') }, { file: 'prices.md', name: 'Weekly market report', problem: null, state: 'new' }])
  workflow()
  const { hash } = imports.state().files[1]!
  expect(imports.use('prices.md', 'other', ID)).toBe(false)
  expect(imports.use('prices.md', hash, ID)).toBe(true)
  expect(imports.state().files[1]).toMatchObject({ state: 'used', workflow: ID })
  writeFileSync(join(folder(), 'prices.md'), EXAMPLE.replace('Weekly', 'Daily'))
  imports.look()
  expect(imports.state().files[1]).toMatchObject({ state: 'changed', name: 'Daily market report' })
  expect(imports.textOf('prices.md')!.before).toBe(EXAMPLE)
  expect(store.workflows()[0]!.name).toBe('Prices')
  rmSync(join(folder(), 'prices.md'))
  imports.look()
  expect([imports.state().files.length, store.workflows().length]).toEqual([1, 1])
})
it('saves new roles with their tools, but never over an existing one, and then none at all', async () => {
  expect((await save([scout])).statusCode).toBe(204)
  expect(readFileSync(join(own(), 'price-scout.md'), 'utf8')).toContain('tools: Read, WebSearch')
  expect(await details('price scout')).toMatchObject({ ...scout, canChange: true, versions: [] })
  for (const name of ['Price Scout', 'reviewer', 'tower-x', 'ünknown']) expect((await save([{ ...scout, name: 'fine' }, { ...scout, name }])).statusCode, name).toBe(409)
  expect((await save([{ ...scout, name: 'bad', tools: ['Read\nmodel: x'] }])).statusCode).toBe(400)
  expect(readdirSync(own())).toEqual(['price-scout.md'])
})
it('replaces an own role as the page showed it, keeps other settings and the version before', async () => {
  writeFileSync(join(own(), 'price-scout.md'), '---\nname: price-scout\ndescription: Old\nmodel: haiku\ntools: Read\n---\n\nOld text.\n')
  await save([])
  const before = await details('price scout').catch(() => null) ?? await details('price-scout')
  const next = { id: before.id, before: before.print, description: 'New: one', instructions: 'New text.', tools: null }
  expect((await save([], [{ ...next, before: 'other' }])).statusCode).toBe(409)
  expect((await save([], [next, next])).statusCode).toBe(409)
  expect((await save([], [next])).statusCode).toBe(204)
  const text = readFileSync(join(own(), 'price-scout.md'), 'utf8')
  expect(text).toContain('model: haiku')
  expect(text).not.toContain('tools:')
  expect(await details(before.name)).toMatchObject({ description: 'New: one', instructions: 'New text.', tools: null, versions: [{ instructions: 'Old text.', tools: ['Read'] }] })
})
it('never changes a role that comes with EverTower', async () => {
  const reviewer = await details('reviewer')
  expect(reviewer.canChange).toBe(false)
  expect((await save([], [{ id: reviewer.id, before: reviewer.print, description: '', instructions: 'Mine', tools: null }])).statusCode).toBe(409)
})
it('exports a workflow with the user’s own roles, and can read it again', async () => {
  await save([scout])
  workflow()
  const response = await call('GET', `/api/workflows/${ID}/export`)
  expect(response.headers['content-disposition']).toContain('prices.md')
  const { draft, problems } = checkImport(response.body)
  expect(problems).toEqual([])
  expect(draft!.roles).toEqual([scout])
  expect(draft!.steps[1]).toMatchObject({ role: 'reviewer', when: 'daily', then: 'you' })
  expect((await details('price scout')).workflows).toEqual(['Prices (ever-news)'])
})
it('asks the next AI tool when one gives nothing usable', async () => {
  think.mockResolvedValueOnce('Sorry, not signed in').mockResolvedValueOnce('```json\n{"instructions":"Both.","contradictions":["One says A."]}\n```')
  const response = await call('POST', '/api/roles/merge', { a: scout, b: { ...scout, name: 'other' } })
  expect(response.json()).toEqual({ instructions: 'Both.', contradictions: ['One says A.'], by: 'pi' })
  expect(think.mock.calls.map((c) => c[0])).toEqual(['claude', 'pi'])
})
it('reviews a file on request, and never sends a password', async () => {
  think.mockResolvedValue('{"suggestions":["Say where the prices go."]}')
  expect((await call('POST', '/api/imports/review', { text: EXAMPLE })).json()).toMatchObject({ suggestions: ['Say where the prices go.'], by: 'claude' })
  think.mockClear()
  expect((await call('POST', '/api/imports/review', { text: `${EXAMPLE}\nghp_${'a1B2'.repeat(9)}` })).statusCode).toBe(409)
  expect(think).not.toHaveBeenCalled()
  think.mockResolvedValue(null)
  expect((await call('POST', '/api/imports/review', { text: EXAMPLE })).statusCode).toBe(502)
})
