import { appendFileSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createCollector } from '../../src/server/collector.ts'
import type { Config } from '../../src/server/config.ts'
import { createEmployer } from '../../src/server/employ.ts'
import { buildServer } from '../../src/server/http.ts'
import { createOutbox } from '../../src/server/outbox.ts'
import { piFolderName } from '../../src/server/pi.ts'
import type { PiRole, PiSession } from '../../src/server/piLink.ts'
import { openStore } from '../../src/server/store.ts'
import type { Store } from '../../src/server/store.ts'
import type { MeetingPlace, NewRole, Person, TowerState } from '../../src/shared/types.ts'
import { piConfig } from '../config.ts'
import * as pi from '../piFixtures.ts'

let root: string, config: Config, store: Store, collector: ReturnType<typeof createCollector>, app: ReturnType<typeof buildServer>
let sessions: PiSession[], given: { sessionId: string; role: PiRole | null }[], answers: boolean
const start = vi.fn(async () => ({ problem: null, output: '' }))
const send = vi.fn(async (_session: string, m: { id: string; text: string }) => ({ ok: true as const, msgId: m.id, exact: true }))
const shop = () => join(root, 'shop')
const openPi = (sessionId: string, cwd = shop(), o: Partial<PiSession> = {}) => { sessions = [...sessions, { ...pi.open(sessionId, cwd), takesRoles: true, role: null, tools: ['read', 'grep', 'find', 'ls', 'bash', 'edit', 'write'], ...o }]; return collector.refreshStates() }
const call = (method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) => app.inject({ method, url, payload, headers: { host: 'localhost:4317' } })
const state = async () => (await call('GET', '/api/state')).json<TowerState>()
const rolesIn = async (query: string) => (await call('GET', `/api/candidates/roles?tool=pi&${query}`)).json<NewRole[]>()
const file = (name: string, tools: string, text = 'Do it well.') => writeFileSync(join(root, `.claude/agents/${name}.md`), `---\nname: ${name}\ndescription: x\ntools: ${tools}\n---\n${text}\n`)
const CLARA = { role: 'writer', name: 'Clara R Shop', photo: '/faces/clara.jpg' }
const printOf = async (role = 'writer') => (await rolesIn(`folder=${shop()}`)).find((r) => r.name === role)?.file?.print
const meet = async (o: object = {}) => call('POST', '/api/candidates', { id: randomUUID(), tool: 'pi', folder: shop(), sessionId: 'p1', print: await printOf(), ...CLARA, ...o })
const met = async () => { await openPi('p1'); const r = await meet(); expect(r.body).toContain('Clara'); return r.json<Person>() }
const roleNow = (id = 'p1') => given.filter((g) => g.sessionId === id).at(-1)?.role
const assignment = { topic: 'Checkout', text: 'Review the checkout.' }
const employ = async (id: string, o: object = {}) => call('POST', `/api/candidates/${id}/employ`, { id: randomUUID(), assignment, print: await printOf(), ...o })

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'tower-')))
  config = { ...piConfig, claudeDir: join(root, '.claude'), dataDir: join(root, 'data'), repos: piConfig.repos.map((r) => ({ ...r, path: join(root, r.name) })), pi: { dir: join(root, '.pi'), linkDir: join(root, 'link'), people: [] } }
  for (const dir of ['.claude/projects', '.claude/agents', 'shop', 'data', ...config.repos.map((r) => r.name)]) mkdirSync(join(root, dir), { recursive: true })
  file('writer', 'Read, Grep, Bash')
  file('coordinator', 'Read, Grep, Glob')
  file('researcher', 'Read, WebSearch')
  sessions = []; given = []; answers = true
  start.mockClear(); send.mockClear()
  store = openStore(':memory:', config)
  const listAgents = async () => '[]'
  collector = createCollector({
    config, store, listAgents, listPi: async () => sessions,
    setPiRole: async (sessionId, role) => {
      if (!answers) return false
      given.push({ sessionId, role })
      sessions = sessions.map((s) => (s.sessionId === sessionId ? { ...s, role: role && { name: role.name, print: role.print } } : s))
      return true
    },
  })
  const employer = createEmployer({ start, listAgents, everyMs: 1, limitMs: 30 })
  app = buildServer({ config, store, collector, employer, outbox: createOutbox({ store, courier: vi.fn(), pi: { send }, states: collector.states, isBusy: (id) => employer.busy.has(id), onChange: collector.outgoingChanged }) })
})

describe('a candidate in pi', () => {
  it('is met in the session the user has opened, and can only read there', async () => {
    const clara = await met()
    const s = await state()
    expect(clara).toMatchObject({ name: 'Clara R Shop', repo: 'shop', candidate: true, tool: 'pi' })
    expect(roleNow()).toMatchObject({ name: 'writer', tools: ['read', 'grep'] })
    expect(roleNow()!.text).toContain('Do it well.')
    expect(s.running).toEqual([])
    expect(s.states.find((x) => x.personId === clara.id)).toMatchObject({ status: 'idle' })
    expect(s.states.find((x) => x.personId === clara.id)!.roleProblem).toBeUndefined()
    expect(s.conversations.filter((c) => c.members.includes(clara.id))).toHaveLength(1)
    expect(start).not.toHaveBeenCalled()
  })
  it('a worker can only read too, although a worker has no limits', async () => {
    await openPi('p1')
    expect((await meet({ role: 'worker', name: 'David W Shop', photo: '/faces/david.jpg', print: undefined })).statusCode).toBe(201)
    expect(roleNow()).toMatchObject({ name: 'worker', tools: ['read', 'grep', 'find', 'ls'] })
  })
  it('keeps the limit when the role file breaks', async () => {
    await met()
    writeFileSync(join(root, '.claude/agents/writer.md'), 'nothing')
    await collector.refreshStates()
    expect(sessions[0]!.role).not.toBeNull()
    expect(roleNow()!.tools).not.toContain('bash')
  })
  it('hears about being a candidate with the first message', async () => {
    const clara = await met()
    const session = (await state()).states.find((s) => s.personId === clara.id)!.sessions[0]!
    expect((await call('POST', '/api/messages', { id: randomUUID(), to: [{ personId: clara.id, session }], text: 'Hello', urgent: false, answers: null })).statusCode).toBe(202)
    await vi.waitFor(() => expect(send).toHaveBeenCalled())
    expect(send.mock.calls[0]![1].text).toContain('before you are employed')
  })
  it('is nobody when pi doesn’t confirm the limit', async () => {
    await openPi('p1')
    answers = false
    const response = await meet()
    expect(response.statusCode).toBe(409)
    const s = await state()
    expect(s.people.some((p) => p.candidate)).toBe(false)
    expect(s.conversations.some((c) => c.name === CLARA.name)).toBe(false)
    expect(s.running.map((r) => r.sessionId)).toEqual(['p1'])
    answers = true
    expect((await meet()).statusCode).toBe(201)
  })
  it('refuses a closed session, one elsewhere, one of someone, an old add-on, and a changed role', async () => {
    expect((await meet()).json()).toMatchObject({ message: expect.stringContaining('closed') })
    await openPi('p2', join(root, 'ever-news'))
    expect((await meet({ sessionId: 'p2' })).json()).toMatchObject({ message: expect.stringContaining('another folder') })
    await openPi('p3', shop(), { takesRoles: false })
    expect((await meet({ sessionId: 'p3' })).json()).toMatchObject({ message: expect.stringContaining('too old') })
    await openPi('p1')
    expect((await meet({ print: 'other' })).json()).toMatchObject({ message: expect.stringContaining('has changed') })
    expect((await meet()).statusCode).toBe(201)
    expect((await meet({ name: 'Emma R Shop', photo: '/faces/emma.jpg' })).json()).toMatchObject({ message: expect.stringContaining('already belongs') })
  })
})

describe('employing in pi', () => {
  it('gives the whole role in the same session, and sends the assignment', async () => {
    const clara = await met()
    expect((await employ(clara.id)).statusCode).toBe(200)
    expect(roleNow()).toMatchObject({ tools: ['read', 'grep', 'bash'] })
    expect(roleNow()!.text).not.toContain('candidate')
    const s = await state()
    const person = s.people.find((p) => p.id === clara.id)!
    expect(person).toMatchObject({ tool: 'pi', assignment })
    expect(person).not.toHaveProperty('candidate')
    expect(s.states.find((x) => x.personId === clara.id)!.roleProblem).toBeUndefined()
    await vi.waitFor(() => expect(send).toHaveBeenCalled())
    expect(send.mock.calls[0]).toMatchObject(['p1', { text: expect.stringContaining('Review the checkout.') }])
    expect(start).not.toHaveBeenCalled()
  })
  it('a worker gets every tool back', async () => {
    await openPi('p1')
    const { id } = (await meet({ role: 'worker', name: 'David W Shop', photo: '/faces/david.jpg', print: undefined })).json<Person>()
    expect((await employ(id, { print: undefined })).statusCode).toBe(200)
    expect(roleNow()).toBeNull()
    expect((await state()).projects).toContain('shop')
  })
  it('asks again when the role has changed since it was shown', async () => {
    const clara = await met()
    const old = await printOf()
    file('writer', 'Read, Grep, Bash, Write')
    expect((await employ(clara.id, { print: old })).json()).toMatchObject({ message: expect.stringContaining('has changed') })
    expect(roleNow()!.tools).toEqual(['read', 'grep'])
    expect((await employ(clara.id)).statusCode).toBe(200)
    expect(roleNow()!.tools).toEqual(['read', 'grep', 'bash', 'write'])
  })
  it('says how to open a closed session again', async () => {
    const clara = await met()
    appendFileSync((() => { const dir = join(root, '.pi/agent/sessions', piFolderName(shop())); mkdirSync(dir, { recursive: true }); return join(dir, '2026-01-02T10-00-00-000Z_p1.jsonl') })(), `${pi.header('p1', { cwd: shop() })}\n${pi.answer('Hi')}\n`)
    collector.tick()
    const print = await printOf()
    sessions = []
    await collector.refreshStates()
    const response = await employ(clara.id, { print })
    expect(response.statusCode).toBe(409)
    expect(response.json()).toMatchObject({ obstacle: { ways: [{ steps: [{ command: expect.stringContaining('pi --session p1') }] }] } })
  })
})

describe('not employing in pi', () => {
  it('leaves the session open, as nobody’s and without the limit', async () => {
    const clara = await met()
    expect((await call('DELETE', `/api/candidates/${clara.id}`)).statusCode).toBe(204)
    const s = await state()
    expect(s.people.some((p) => p.id === clara.id)).toBe(false)
    expect(s.running.map((r) => r.sessionId)).toEqual(['p1'])
    expect(roleNow()).toBeNull()
    expect(start).not.toHaveBeenCalled()
    expect((await meet()).statusCode).toBe(201)
  })
  it('waits until the agent has finished', async () => {
    const clara = await met()
    sessions = sessions.map((s) => ({ ...s, busy: true }))
    await collector.refreshStates()
    expect((await call('DELETE', `/api/candidates/${clara.id}`)).statusCode).toBe(409)
    expect(roleNow()!.tools).toEqual(['read', 'grep'])
  })
})

describe('where someone can be met', () => {
  const place = (query: string) => call('GET', `/api/candidates/place?${query}`)
  it('is any project folder, with the command for pi', async () => {
    expect((await place(`folder=${shop()}`)).json<MeetingPlace>()).toEqual({ project: 'shop', path: shop(), command: `cd '${shop()}' && pi` })
    expect((await place('project=ever-news')).json()).toMatchObject({ project: 'ever-news', path: join(root, 'ever-news') })
    expect((await place(`folder=${join(root, 'ever-news')}`)).json()).toMatchObject({ project: 'ever-news' })
  })
  it('is not everything at once, EverTower’s data, or nothing', async () => {
    for (const folder of ['/', '~', join(root, 'data'), join(root, 'missing')]) expect((await place(`folder=${encodeURIComponent(folder)}`)).statusCode, folder).toBe(400)
    expect((await place('project=x')).statusCode).toBe(400)
  })
  it('a coordinator has a folder of its own, also in pi, and reads its projects', async () => {
    const { path, command } = (await place('coordinator=yes')).json<MeetingPlace>()
    expect(command).toBe(`mkdir -p '${path}' && cd '${path}' && pi`)
    mkdirSync(path, { recursive: true })
    await openPi('c1', path)
    const print = await printOf('coordinator')
    const { id } = (await meet({ role: 'coordinator', name: 'Henry C', photo: '/faces/david.jpg', sessionId: 'c1', covers: ['ever-news'], print })).json<Person>()
    const s = await state()
    expect(s.people.find((p) => p.id === id)).toMatchObject({ covers: ['ever-news'], tool: 'pi' })
    expect(s.projects).not.toContain('coordination')
    await employ(id, { print })
    await vi.waitFor(() => expect(send).toHaveBeenCalled())
    expect(send.mock.calls[0]![1].text).toContain(join(root, 'ever-news'))
  })
  it('says which roles pi can’t have', async () => {
    await openPi('p1')
    const roles = await rolesIn(`folder=${shop()}&session=p1`)
    expect(roles.find((r) => r.name === 'writer')).toMatchObject({ obstacle: null, tools: ['Read', 'Grep', 'Bash'] })
    expect(roles.find((r) => r.name === 'researcher')!.obstacle!.reason).toContain('WebSearch')
    expect((await call('GET', `/api/candidates/roles?tool=pi&folder=${shop()}&session=gone`)).statusCode).toBe(404)
  })
})

it('Claude Code can start in a folder EverTower doesn’t know yet', async () => {
  const response = await call('POST', '/api/candidates', { id: randomUUID(), folder: shop(), ...CLARA })
  expect(response.statusCode).toBe(409)
  expect(start).toHaveBeenCalledWith(expect.arrayContaining(['--name', 'Clara R Shop']), shop())
})
