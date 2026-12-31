import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createCollector } from '../../src/server/collector.ts'
import type { Config } from '../../src/server/config.ts'
import { copilotFile } from '../../src/server/copilot.ts'
import { createEmployer } from '../../src/server/employ.ts'
import { buildServer } from '../../src/server/http.ts'
import { createOutbox } from '../../src/server/outbox.ts'
import type { AddOnSession } from '../../src/server/piLink.ts'
import { openStore } from '../../src/server/store.ts'
import type { Store } from '../../src/server/store.ts'
import type { NewRole, Person, TowerState } from '../../src/shared/types.ts'
import { testConfig } from '../config.ts'
import * as cp from '../copilotFixtures.ts'

let root: string, config: Config, store: Store, collector: ReturnType<typeof createCollector>, app: ReturnType<typeof buildServer>
let open: AddOnSession[]
const start = vi.fn(async () => ({ problem: null, output: '' }))
const send = vi.fn(async (_session: string, m: { id: string; text: string }) => ({ ok: true as const, msgId: m.id, exact: true }))
const own = () => join(root, 'own-roles')
const shop = () => join(root, 'shop')
const READING = ['view', 'grep', 'glob']
const ALL = [...READING, 'create', 'edit', 'skill', 'sql']
const TOOLS: Record<string, string[]> = { writer: ['Read', 'Edit', 'Write'], coordinator: ['Read', 'Grep', 'Glob'], tester: ['Read', 'Bash'] }
const active = (name: string) => ({ name, path: join(own(), `${name}.md`), tools: TOOLS[name]! })
const session = (o: Partial<AddOnSession> = {}): AddOnSession => ({ sessionId: 'c1', cwd: shop(), name: 'Shop', busy: false, active: active('writer'), available: READING, ...o })
const see = (...sessions: AddOnSession[]) => { open = sessions; return collector.refreshStates() }
const call = (method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) => app.inject({ method, url, payload, headers: { host: 'localhost:4317' } })
const state = async () => (await call('GET', '/api/state')).json<TowerState>()
const of = async (id: string) => (await state()).states.find((s) => s.personId === id)!
const role = async (query: string, name = 'writer') => (await call('GET', `/api/candidates/roles?tool=copilot&${query}`)).json<NewRole[]>().find((r) => r.name === name)!
const CLARA = { role: 'writer', name: 'Clara W Shop', photo: '/faces/clara.jpg' }
const meet = (o: object = {}) => call('POST', '/api/candidates', { id: randomUUID(), tool: 'copilot', folder: shop(), sessionId: 'c1', ...CLARA, ...o })
const met = async (o: object = {}) => { await see(session()); const r = await meet(o); expect(r.statusCode, r.body).toBe(201); return r.json<Person>() }
const employ = (id: string) => call('POST', `/api/candidates/${id}/employ`, { id: randomUUID(), assignment: { topic: 'Texts', text: 'Improve the texts.' } })

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'tower-')))
  config = { ...testConfig, claudeDir: join(root, '.claude'), dataDir: join(root, 'data'), rolesDir: own(), repos: testConfig.repos.map((r) => ({ ...r, path: join(root, r.name) })), copilot: { dir: join(root, '.copilot'), linkDir: join(root, 'link') } }
  for (const dir of ['.claude/projects', '.claude/agents', '.copilot/agents', 'shop', 'data', 'own-roles', ...config.repos.map((r) => r.name)]) mkdirSync(join(root, dir), { recursive: true })
  for (const [name, tools] of Object.entries(TOOLS)) writeFileSync(join(own(), `${name}.md`), `---\nname: ${name}\ndescription: x\ntools: ${tools.join(', ')}\n---\nDo it well.\n`)
  symlinkSync(own(), join(root, '.copilot/agents/ever-tower-own'))
  symlinkSync(own(), join(root, '.claude/agents/ever-tower-own'))
  open = []
  start.mockClear(); send.mockClear()
  store = openStore(':memory:', config)
  const listAgents = async () => '[]'
  collector = createCollector({ config, store, listAgents, listCopilot: async () => open })
  const employer = createEmployer({ start, listAgents, everyMs: 1, limitMs: 30 })
  app = buildServer({ config, store, collector, employer, outbox: createOutbox({ store, courier: vi.fn(), copilot: { send }, states: collector.states, isBusy: (id) => employer.busy.has(id), onChange: collector.outgoingChanged }) })
})

describe('a candidate in Copilot', () => {
  it('gets a command that only lets them read', async () => {
    expect(await role(`folder=${shop()}`)).toMatchObject({ obstacle: null, command: `cd '${shop()}' && copilot --agent writer --available-tools=view,grep,glob` })
    expect(await role(`folder=${shop()}`, 'worker')).toMatchObject({ obstacle: null, command: `cd '${shop()}' && copilot --available-tools=view,grep,glob` })
  })
  it('is met in the session the user has opened', async () => {
    await see(session())
    expect((await state()).running).toMatchObject([{ sessionId: 'c1', onlyReads: true }])
    const clara = await met()
    expect(clara).toMatchObject({ candidate: true, tool: 'copilot', repo: 'shop' })
    expect((await state()).running).toEqual([])
    expect(await of(clara.id)).toMatchObject({ status: 'idle', restart: `cd '${shop()}' && copilot --resume c1 --agent writer --available-tools=view,grep,glob` })
    expect(await of(clara.id)).not.toHaveProperty('roleProblem')
    expect(start).not.toHaveBeenCalled()
  })
  it.each([
    ['it can do more', () => session({ available: ALL }), 'can do more than read'],
    ['it doesn’t say what it can do', () => session({ available: null }), 'doesn’t tell yet'],
    ['its tools aren’t there yet', () => session({ available: [] }), 'doesn’t tell yet'],
    ['its add-on is too old', () => { const { available: _, ...rest } = session(); return rest }, 'too old'],
    ['another role is active', () => session({ active: active('tester') }), '“tester” is active'],
    ['no role is active', () => session({ active: null }), 'doesn’t have the role'],
    ['it is somewhere else', () => session({ cwd: '/elsewhere' }), 'another folder'],
  ])('is refused when %s', async (_why, make, reason) => {
    await see(make())
    const r = await meet()
    expect(r.statusCode).toBe(409)
    expect(r.json<{ message: string }>().message).toContain(reason)
    expect((await state()).people.some((p) => p.candidate)).toBe(false)
  })
  it('gets no messages while the session can do more, and the page says what to do', async () => {
    const clara = await met()
    await see(session({ available: ALL }))
    const { roleProblem } = await of(clara.id)
    expect(roleProblem!.ways.map((w) => w.title)).toEqual(['Employ them', 'Or keep talking first'])
    expect(roleProblem!.ways[1]!.steps[1]!.command).toContain('--resume c1 --agent writer --available-tools=view,grep,glob')
  })
  it('is employed once the same session is open with the whole role', async () => {
    const clara = await met()
    const command = `cd '${shop()}' && copilot --resume c1 --agent writer`
    expect((await of(clara.id)).toEmploy!.ways[0]!.steps).toMatchObject([{ text: expect.stringContaining('/exit') }, { command }])
    expect((await employ(clara.id)).statusCode).toBe(409)
    await see()
    expect((await of(clara.id)).toEmploy!.ways[0]!.steps).toMatchObject([{ command }])
    expect((await employ(clara.id)).statusCode).toBe(409)
    expect((await state()).people.find((p) => p.id === clara.id)).toMatchObject({ candidate: true })
    await see(session({ available: [] }))
    expect((await employ(clara.id)).statusCode).toBe(409)
    await see(session({ available: ALL }))
    expect(await of(clara.id)).not.toHaveProperty('toEmploy')
    expect((await employ(clara.id)).statusCode).toBe(200)
    expect((await state()).people.find((p) => p.id === clara.id)).not.toHaveProperty('candidate')
    expect(await of(clara.id)).not.toHaveProperty('roleProblem')
    await vi.waitFor(() => expect(send).toHaveBeenCalledWith('c1', expect.objectContaining({ text: expect.stringContaining('Improve the texts.') })))
  })
  it('that only reads anyway needs no second start, and may read all chosen projects', async () => {
    const [a] = config.repos
    const dir = join(root, 'data/coordinator')
    const query = `folder=${shop()}&covers=${a!.name}`
    const { command } = await role(query, 'coordinator')
    expect(command).toBe(`mkdir -p '${dir}' && cd '${dir}' && copilot --agent coordinator --available-tools=view,grep,glob --add-dir '${a!.path}'`)
    await see(session({ cwd: dir, active: active('coordinator') }))
    const r = await meet({ role: 'coordinator', name: 'Henry C', photo: '/faces/clara.jpg', covers: [a!.name] })
    expect(r.statusCode, r.body).toBe(201)
    const { id } = r.json<Person>()
    expect(await of(id)).not.toHaveProperty('toEmploy')
    expect((await of(id)).restart).toContain(`--add-dir '${a!.path}'`)
    expect((await employ(id)).statusCode).toBe(200)
    expect((await of(id)).restart).toBe(`cd '${dir}' && copilot --resume c1 --add-dir '${a!.path}'`)
  })
  it('leaves without the session being ended', async () => {
    const clara = await met()
    expect((await call('DELETE', `/api/candidates/${clara.id}`)).statusCode).toBe(204)
    expect((await state()).running).toMatchObject([{ sessionId: 'c1' }])
  })
})
