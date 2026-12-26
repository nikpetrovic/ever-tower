import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createCollector } from '../../src/server/collector.ts'
import type { Config } from '../../src/server/config.ts'
import { createEmployer } from '../../src/server/employ.ts'
import { buildServer } from '../../src/server/http.ts'
import { createOutbox } from '../../src/server/outbox.ts'
import { openStore } from '../../src/server/store.ts'
import type { Store } from '../../src/server/store.ts'
import type { Person, TowerState } from '../../src/shared/types.ts'
import { testConfig } from '../config.ts'
import * as fx from '../fixtures.ts'

interface Agent { sessionId: string; id: string; kind: string; cwd: string; name: string; pid?: number; status: string }
let root: string, config: Config, store: Store, collector: ReturnType<typeof createCollector>, app: ReturnType<typeof buildServer>
let agents: Agent[], problem: string | null, count: number
/** What happens between starting a session and hearing about it. */
let onBegin: (() => Promise<void> | void) | null, saysId: boolean
const news = () => join(root, 'ever-news')
const file = (id: string) => join(root, '.claude/projects', news().replace(/[^a-zA-Z0-9]/g, '-'), `${id}.jsonl`)
const append = (id: string, ...lines: string[]) => { mkdirSync(join(file(id), '..'), { recursive: true }); appendFileSync(file(id), lines.map((l) => `${l}\n`).join('')) }
const courier = vi.fn(async (_to: string, _text: string) => ({ ok: true as const, msgId: `m${courier.mock.calls.length}`, exact: true }))
const start = vi.fn(async (args: string[], cwd: string) => {
  if (problem) return { problem, output: '' }
  if (args[0] === 'stop') {
    agents = agents.map((a) => (a.id === args[1] ? { ...a, pid: undefined } : a))
    return { problem: null, output: '' }
  }
  const id = `${String(++count).padStart(8, '0')}-1111-4222-8333-444455556666`
  agents = [...agents, { sessionId: id, id: id.slice(0, 8), kind: 'background', cwd, name: args[args.indexOf('--name') + 1]!, pid: 1, status: 'idle' }]
  await onBegin?.()
  return { problem: null, output: saysId ? `backgrounded · ${id.slice(0, 8)} · x\n` : '' }
})
const wake = vi.fn(async (sessionId: string) => { agents = agents.map((a) => (a.sessionId === sessionId ? { ...a, pid: 9 } : a)); return { ok: true as const, name: CLARA.name } })
const openOnes = () => agents.filter((a) => a.pid !== undefined).map((a) => a.sessionId)
const call = (method: 'GET' | 'POST' | 'DELETE' | 'PATCH', url: string, payload?: object) => app.inject({ method, url, payload, headers: { host: 'localhost:4317' } })
const state = async () => (await call('GET', '/api/state')).json<TowerState>()
const look = async () => { collector.tick(); await collector.refreshStates() }
const says = async (id: string, text: string) => { append(id, fx.agentSetting('researcher', id), fx.closing(text, { sessionId: id, cwd: news(), id: `c-${id}-${text}` })); await look() }
const create = () => {
  const listAgents = async () => JSON.stringify(agents)
  collector = createCollector({ config, store, listAgents })
  const employer = createEmployer({ start, listAgents, everyMs: 1, limitMs: 30 })
  const outbox = createOutbox({ store, courier, states: collector.states, wake, isBusy: (id) => employer.busy.has(id), onChange: collector.outgoingChanged })
  app = buildServer({ config, store, collector, outbox, employer })
}
const CLARA = { project: 'ever-news', role: 'researcher', name: 'Clara R News', photo: '/faces/clara.jpg' }
const meet = async (o: object = {}) => call('POST', '/api/candidates', { id: randomUUID(), ...CLARA, ...o })
const met = async (o: object = {}) => { const p = (await meet(o)).json<Person>(); await look(); return p }
const sessionOf = (id: string) => collector.states().find((s) => s.personId === id)!.consoles![0]!.sessionId!
const assignment = { topic: 'Weather API', text: 'Find a weather API.' }
const employ = (id: string, o: object = {}) => call('POST', `/api/candidates/${id}/employ`, { id: randomUUID(), assignment, ...o })
const write = (id: string, o: object = {}) => call('POST', '/api/messages', { id: randomUUID(), to: [{ personId: id, session: CLARA.name }], text: 'Hello', urgent: false, answers: null, ...o })

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'tower-'))
  config = { ...testConfig, claudeDir: join(root, '.claude'), dataDir: join(root, 'data'), repos: testConfig.repos.map((r) => ({ ...r, path: join(root, r.name) })) }
  mkdirSync(join(root, '.claude/projects'), { recursive: true })
  mkdirSync(join(root, '.claude/agents'))
  for (const r of config.repos) mkdirSync(r.path)
  for (const name of ['researcher', 'ever-news-liaison']) writeFileSync(join(root, `.claude/agents/${name}.md`), fx.agentFile(name))
  agents = []; problem = null; count = 0; onBegin = null; saysId = true
  wake.mockClear()
  courier.mockClear(); start.mockClear()
  store = openStore(join(root, 'tower.db'), config)
  create()
})

describe('meeting a candidate', () => {
  it('has a conversation of their own, and can get messages before the first one', async () => {
    const clara = await met()
    const s = await state()
    expect(clara).toMatchObject({ name: 'Clara R News', candidate: true })
    expect(s.conversations.filter((c) => c.members.includes(clara.id))).toMatchObject([{ name: 'Clara R News', members: [clara.id] }])
    expect(s.states.find((x) => x.personId === clara.id)).toMatchObject({ status: 'idle' })
    expect(s.states.find((x) => x.personId === clara.id)!.roleProblem).toBeUndefined()
    expect(s.running).toEqual([])
    expect((await write(clara.id)).statusCode).toBe(202)
    await vi.waitFor(() => expect(courier).toHaveBeenCalled())
    expect(courier.mock.calls[0]![1]).toContain('before you are employed')
  })
  it('the same request starts only one', async () => {
    const id = randomUUID()
    const all = await Promise.all([meet({ id }), meet({ id })])
    expect((await meet({ id })).json<Person>().id).toBe(id)
    expect(all.map((r) => r.statusCode)).toEqual([201, 201])
    expect(start).toHaveBeenCalledTimes(1)
  })
  it('nobody is added when starting fails', async () => {
    problem = 'Workspace not trusted.'
    const response = await meet()
    expect(response.statusCode).toBe(409)
    expect(response.json()).toMatchObject({ obstacle: { ways: [{}] } })
    const s = await state()
    expect(s.people.some((p) => p.candidate)).toBe(false)
    expect(s.usedPhotos).not.toContain(CLARA.photo)
  })
  it('refuses unknown projects, roles without instructions, used names and photos', async () => {
    for (const o of [{ project: 'x' }, { role: 'writer' }, { role: 'nothing' }, { name: 'EverTower' }, { photo: '/faces/nora.jpg' }]) expect((await meet(o)).statusCode, JSON.stringify(o)).toBeGreaterThanOrEqual(400)
    await met()
    expect((await meet({ photo: '/faces/emma.jpg' })).statusCode).toBe(409)
    expect(start).toHaveBeenCalledTimes(1)
  })
  it('says which roles work in a project', async () => {
    const roles = (await call('GET', '/api/candidates/roles?project=ever-news')).json<{ name: string; obstacle: object | null }[]>()
    expect(roles.find((r) => r.name === 'researcher')!.obstacle).toBeNull()
    expect(roles.find((r) => r.name === 'worker')!.obstacle).toBeNull()
    expect(roles.find((r) => r.name === 'writer')!.obstacle).not.toBeNull()
  })
  it('is in no group, is unknown to colleagues, and isn’t reached with others', async () => {
    const clara = await met()
    expect((await call('POST', '/api/conversations', { name: 'x', members: [clara.id], updates: 'none' })).statusCode).toBe(400)
    expect((await call('PATCH', `/api/people/${clara.id}`, { name: 'Other' })).statusCode).toBe(404)
    expect((await call('DELETE', `/api/people/${clara.id}`)).statusCode).toBe(404)
    await write(clara.id, { audience: 'all' })
    expect(courier).not.toHaveBeenCalled()
  })
  it('doesn’t take the sessions of a colleague with the same role', async () => {
    agents = [{ sessionId: 'old', id: 'aa', kind: 'interactive', cwd: news(), name: 'old one', pid: 1, status: 'idle' }]
    await says('old', 'By old')
    const marina = (await call('POST', '/api/people', { sessionId: 'old', name: 'Marina R News', role: 'researcher', photo: '/faces/emma.jpg' })).json<Person>()
    const clara = await met()
    await says(sessionOf(clara.id), 'By Clara')
    const authorOf = async (text: string) => (await state()).items.find((i) => i.text === text)!.from
    expect(await authorOf('By old')).toEqual({ type: 'person', personId: marina.id })
    expect(await authorOf('By Clara')).toEqual({ type: 'person', personId: clara.id })
    expect((await employ(clara.id)).statusCode).toBe(200)
    await look()
    expect(await authorOf('By old')).toEqual({ type: 'person', personId: marina.id })
  })
})

describe('employing', () => {
  it('goes on in a copy with the whole role, and starts to work', async () => {
    const clara = await met()
    const before = sessionOf(clara.id)
    await says(before, 'What is the goal?')
    const response = await employ(clara.id)
    expect(response.statusCode).toBe(200)
    await vi.waitFor(() => expect(courier).toHaveBeenCalledTimes(1))
    expect(courier.mock.calls[0]![1]).toContain('Find a weather API.')
    expect(courier.mock.calls[0]![1]).not.toContain('before you are employed')
    const person = (await state()).people.find((p) => p.id === clara.id)!
    expect(person.candidate).toBeUndefined()
    expect(person.assignment).toMatchObject(assignment)
    expect(sessionOf(clara.id)).not.toBe(before)
    // Closed later, only the copy is woken.
    const copy = sessionOf(clara.id)
    await says(copy, 'I’m ready.')
    append(before, fx.closing('Late', { sessionId: before, cwd: news(), id: 'late', at: '2099-01-01T00:00:00Z' }))
    agents = agents.map((a) => ({ ...a, pid: undefined }))
    await look()
    expect(collector.states().find((s) => s.personId === clara.id)!.asleep!.sessionId).toBe(copy)
  })
  it('needs an assignment, and happens once', async () => {
    const clara = await met()
    expect((await employ(clara.id, { assignment: { topic: 'x', text: ' ' } })).statusCode).toBe(400)
    const all = await Promise.all([employ(clara.id), employ(clara.id)])
    // The second one comes too late or too early, depending on the moment.
    expect(all.map((r) => (r.statusCode === 200 ? 'employed' : 'refused')).toSorted()).toEqual(['employed', 'refused'])
    expect((await employ(clara.id)).statusCode).toBe(404)
    expect(start.mock.calls.filter(([a]) => a.includes('--resume'))).toHaveLength(1)
  })
  it('someone stays a candidate when it fails', async () => {
    const clara = await met()
    problem = 'No.'
    expect((await employ(clara.id)).statusCode).toBe(409)
    expect((await state()).people.find((p) => p.id === clara.id)!.candidate).toBe(true)
  })
  it('is still known after a restart', async () => {
    const clara = await met()
    store.close()
    store = openStore(join(root, 'tower.db'), config)
    create()
    await look()
    expect((await state()).people.find((p) => p.id === clara.id)!.candidate).toBe(true)
    expect(collector.states().find((s) => s.personId === clara.id)!.roleProblem).toBeUndefined()
  })
})

describe('not employing', () => {
  it('ends the session and leaves nothing behind', async () => {
    const clara = await met()
    await says(sessionOf(clara.id), 'Hello')
    expect((await call('DELETE', `/api/candidates/${clara.id}`)).statusCode).toBe(204)
    const s = await state()
    expect(s.people.some((p) => p.id === clara.id)).toBe(false)
    expect(s.conversations.some((c) => c.members.includes(clara.id))).toBe(false)
    expect(s.usedPhotos).not.toContain(CLARA.photo)
    expect(agents[0]!.pid).toBeUndefined()
    expect((await meet()).statusCode).toBe(201)
  })
  it('keeps the candidate when the session can’t be ended', async () => {
    const clara = await met()
    problem = 'No.'
    expect((await call('DELETE', `/api/candidates/${clara.id}`)).statusCode).toBe(409)
    expect((await state()).people.some((p) => p.id === clara.id)).toBe(true)
  })
  it('never removes a colleague', async () => {
    expect((await call('DELETE', '/api/candidates/nora')).statusCode).toBe(404)
  })
})

describe('when something goes wrong in between', () => {
  const marina = async () => {
    agents = [{ sessionId: 'old', id: 'aa', kind: 'interactive', cwd: news(), name: 'old one', pid: 1, status: 'idle' }]
    await says('old', 'By old')
    return (await call('POST', '/api/people', { sessionId: 'old', name: 'Marina R News', role: 'researcher', photo: '/faces/emma.jpg' })).json<Person>()
  }
  it('a copy that isn’t confirmed is ended, and never counts as a colleague’s', async () => {
    const { id } = await marina()
    const clara = await met()
    const before = sessionOf(clara.id)
    saysId = false
    expect((await employ(clara.id)).statusCode).toBe(409)
    const copy = agents.at(-1)!.sessionId
    expect(copy).not.toBe(before)
    expect(openOnes()).toEqual(['old'])
    await says(copy, 'I’m ready.')
    expect((await state()).items.find((i) => i.text === 'I’m ready.')!.from).toEqual({ type: 'person', personId: clara.id })
    expect(collector.sessionsOf(id).map((s) => s.session)).toEqual(['old'])
    saysId = true
    expect((await employ(clara.id)).statusCode).toBe(200)
    expect(openOnes()).toHaveLength(2)
  })
  it('a copy left over from before a restart is ended too', async () => {
    const clara = await met()
    store.setAttempt({ person: clara.id, name: CLARA.name, path: news(), at: new Date().toISOString(), before: [] })
    agents = [...agents, { ...agents[0]!, sessionId: '99999999-1111-4222-8333-444455556666', id: '99999999' }]
    create()
    await app.ready()
    await vi.waitFor(() => expect(openOnes()).toEqual([agents[0]!.sessionId]))
    expect(store.attempts()).toEqual([])
  })
  it('never ends a session that was there before, whatever its name', async () => {
    const own = { sessionId: '77777777-1111-4222-8333-444455556666', id: '77777777', kind: 'background', cwd: news(), name: CLARA.name, pid: 1, status: 'idle' }
    agents = [own]
    expect((await meet()).statusCode).toBe(409)
    await new Promise((done) => setTimeout(done, 20))
    expect(openOnes()).toEqual([own.sessionId])
    expect(start).not.toHaveBeenCalled()
    agents = []
    const clara = await met()
    agents = [...agents, own]
    expect((await employ(clara.id)).statusCode).toBe(409)
    expect(openOnes()).toContain(own.sessionId)
  })
  it('a start that isn’t confirmed leaves no session and no used name', async () => {
    saysId = false
    expect((await meet()).statusCode).toBe(409)
    expect(openOnes()).toEqual([])
    saysId = true
    expect((await meet()).statusCode).toBe(201)
    expect(openOnes()).toHaveLength(1)
  })
  it('two starts at once can’t have the same name or photo', async () => {
    onBegin = () => new Promise((done) => setTimeout(done, 20))
    const all = await Promise.all([meet(), meet(), meet({ name: 'Other' })])
    expect(all.map((r) => r.statusCode)).toEqual([201, 409, 409])
  })
  it('no message wakes the old session while someone is being employed', async () => {
    const clara = await met()
    const old = sessionOf(clara.id)
    let answer: Awaited<ReturnType<typeof write>> | undefined
    onBegin = async () => { answer = await write(clara.id, { to: [{ personId: clara.id, session: CLARA.name, wake: old }] }) }
    expect((await employ(clara.id)).statusCode).toBe(200)
    expect(answer!.statusCode).toBe(409)
    // A page that doesn't know yet asks for the old one: the message goes to the new one.
    expect((await write(clara.id, { to: [{ personId: clara.id, session: CLARA.name, wake: old }] })).statusCode).toBe(202)
    await vi.waitFor(() => expect(courier).toHaveBeenCalledTimes(2))
    expect(wake).not.toHaveBeenCalled()
    expect(openOnes()).toEqual([sessionOf(clara.id)])
  })
  it('waits for a message that is still on its way', async () => {
    const clara = await met()
    let arrive = () => {}
    courier.mockImplementationOnce(() => new Promise((done) => { arrive = () => done({ ok: true, msgId: 'x', exact: true }) }))
    await write(clara.id)
    expect((await employ(clara.id)).statusCode).toBe(409)
    expect((await call('DELETE', `/api/candidates/${clara.id}`)).statusCode).toBe(409)
    arrive()
    await vi.waitFor(async () => expect((await employ(clara.id)).statusCode).toBe(200))
  })
  it('a first task that can’t be sent is shown as failed', async () => {
    const clara = await met()
    onBegin = () => rmSync(join(root, '.claude/agents/researcher.md'))
    expect((await employ(clara.id)).statusCode).toBe(200)
    const sent = (await state()).items.filter((i) => i.outgoing)
    expect(sent.map((i) => i.outgoing!.state)).toEqual(['failed'])
  })
})
