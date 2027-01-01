import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createBriefing } from '../../src/server/briefing.ts'
import { createCollector } from '../../src/server/collector.ts'
import type { Config } from '../../src/server/config.ts'
import { createEmployer } from '../../src/server/employ.ts'
import { buildServer } from '../../src/server/http.ts'
import { createMeetings, saidIn } from '../../src/server/meeting.ts'
import { createPost } from '../../src/server/post.ts'
import { createOutbox } from '../../src/server/outbox.ts'
import { saveCandidate } from '../../src/server/roster.ts'
import { openStore } from '../../src/server/store.ts'
import type { Store } from '../../src/server/store.ts'
import type { Person, TowerState } from '../../src/shared/types.ts'
import { testConfig } from '../config.ts'
import * as fx from '../fixtures.ts'

interface Agent { sessionId: string; id: string; kind: string; cwd: string; name: string; pid?: number; status: string }
let root: string, config: Config, store: Store, collector: ReturnType<typeof createCollector>, app: ReturnType<typeof buildServer>
let meetings: ReturnType<typeof createMeetings>
let agents: Agent[], problem: string | null, count: number
/** What happens between starting a session and hearing about it. */
let onBegin: (() => Promise<void> | void) | null, saysId: boolean
const news = () => join(root, 'ever-news')
const tower = () => join(root, 'ever-tower')
const file = (id: string, cwd = news()) => join(root, '.claude/projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'), `${id}.jsonl`)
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
const call = (method: 'GET' | 'POST' | 'DELETE' | 'PATCH' | 'PUT', url: string, payload?: object) => app.inject({ method, url, payload, headers: { host: 'localhost:4317' } })
const state = async () => (await call('GET', '/api/state')).json<TowerState>()
const look = async () => { collector.tick(); await collector.refreshStates() }
const says = async (id: string, text: string) => { append(id, fx.agentSetting('researcher', id), fx.closing(text, { sessionId: id, cwd: news(), id: `c-${id}-${text}` })); await look() }
const create = () => {
  const listAgents = async () => JSON.stringify(agents)
  collector = createCollector({ config, store, listAgents, towerDir: tower() })
  const employer = createEmployer({ start, listAgents, everyMs: 1, limitMs: 30 })
  const outbox = createOutbox({ store, courier, states: collector.states, wake, isBusy: (id) => employer.busy.has(id), saidIn: (chat, person, onlyYours) => saidIn({ store, items: collector.items }, chat, person, onlyYours), onChange: collector.outgoingChanged })
  const post = createPost({ store, personOf: collector.personForSession, states: collector.states, links: {}, pass: outbox.passOn, onChange: collector.outgoingChanged })
  meetings = createMeetings({ store, items: collector.items, states: collector.states, send: outbox.send, onLetter: post.look })
  const briefing = createBriefing({ store, items: collector.items, states: collector.states, send: outbox.send, canWrite: () => true })
  app = buildServer({ config, store, collector, outbox, employer, briefing, meetings })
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
  config = { ...testConfig, claudeDir: join(root, '.claude'), dataDir: join(root, 'data'), repos: [...testConfig.repos.map((r) => ({ ...r, path: join(root, r.name) })), { name: 'ever-tower', path: tower() }] }
  mkdirSync(join(root, '.claude/projects'), { recursive: true })
  mkdirSync(join(root, '.claude/agents'))
  for (const r of config.repos) mkdirSync(r.path)
  for (const name of ['researcher', 'ever-news-liaison']) writeFileSync(join(root, `.claude/agents/${name}.md`), fx.agentFile(name))
  mkdirSync(join(tower(), '.claude/agents'), { recursive: true })
  writeFileSync(join(tower(), '.claude/agents/security-auditor.md'), fx.agentFile('security-auditor', 'tools: Read, Grep, Bash\n'))
  writeFileSync(join(root, '.claude/agents/tower-security-auditor.md'), fx.agentFile('tower-security-auditor', 'tools: Read, Grep, Bash\n'))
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

describe('auditors', () => {
  const LEO = { role: 'security auditor', name: 'Leo S News', photo: '/faces/leo.jpg' }
  it('run in the project they examine, like everyone else', async () => {
    const leo = await met(LEO)
    expect(leo).toMatchObject({ repo: 'ever-news', candidate: true })
    expect(start.mock.calls[0]).toEqual([['--bg', '--name', LEO.name, '--agent', 'tower-security-auditor', '--tools', 'Read,Grep', '--strict-mcp-config'], news()])
    expect(collector.states().find((s) => s.personId === leo.id)!.roleProblem).toBeUndefined()
    expect((await employ(leo.id)).statusCode).toBe(200)
    expect(start.mock.calls.at(-1)![0]).toEqual(expect.arrayContaining(['--resume', '--agent', 'tower-security-auditor']))
    expect(start.mock.calls.at(-1)![1]).toBe(news())
    await look()
    expect(collector.states().find((s) => s.personId === leo.id)).toMatchObject({ status: 'idle' })
    expect(collector.states().find((s) => s.personId === leo.id)!.roleProblem).toBeUndefined()
  })
  it('don’t need EverTower’s folder among the projects', async () => {
    config = { ...config, repos: config.repos.filter((r) => r.name !== 'ever-tower') }
    store = openStore(join(root, 'other.db'), config)
    create()
    expect((await meet(LEO)).statusCode).toBe(201)
  })
  it('need no access to another folder for EverTower itself', async () => {
    await met({ ...LEO, project: 'ever-tower' })
    expect(start.mock.calls[0]![0]).not.toContain('--add-dir')
  })
})

describe('auditors from before, who work from EverTower’s folder', () => {
  const LEO = { role: 'security auditor', name: 'Leo S News', photo: '/faces/leo.jpg' }
  const OLD = 'cccccccc-1111-4222-8333-444455556666'
  const metBefore = async (): Promise<{ id: string }> => {
    const id = randomUUID()
    agents = [...agents, { sessionId: OLD, id: OLD.slice(0, 8), kind: 'background', cwd: tower(), name: LEO.name, pid: 1, status: 'idle' }]
    saveCandidate(store, { ...LEO, id, repo: 'ever-news', path: tower(), agent: 'security-auditor', tool: 'claude', sessions: [] }, { session: OLD, folder: tower(), succession: null })
    collector.peopleChanged()
    await look()
    return { id }
  }
  it('are employed there, with access to the project', async () => {
    const { id } = await metBefore()
    await write(id, { to: [{ personId: id, session: LEO.name }] })
    await vi.waitFor(() => expect(courier).toHaveBeenCalled())
    expect(courier.mock.calls[0]![1]).toContain(`is in the folder ${news()}`)
    expect((await employ(id)).statusCode).toBe(200)
    expect(start.mock.calls.at(-1)![0]).toEqual(expect.arrayContaining(['--resume', '--add-dir', news(), '--agent', 'security-auditor']))
    expect(start.mock.calls.at(-1)![1]).toBe(tower())
    await look()
    expect(collector.states().find((s) => s.personId === id)).toMatchObject({ status: 'idle' })
    expect(collector.states().find((s) => s.personId === id)!.roleProblem).toBeUndefined()
  })
  const inTower = async (id: string, agent = 'security-auditor') => {
    agents = [...agents.filter((a) => a.sessionId !== id), { sessionId: id, id: id.slice(0, 8), kind: 'interactive', cwd: tower(), name: 'in a terminal', pid: 5, status: 'idle' }]
    mkdirSync(join(file(id, tower()), '..'), { recursive: true })
    appendFileSync(file(id, tower()), [fx.agentSetting(agent, id), fx.closing(`By ${id}`, { sessionId: id, cwd: tower(), id: `c-${id}` })].map((l) => `${l}\n`).join(''))
    await look()
  }
  const employed = async () => {
    const leo = await metBefore()
    expect((await employ(leo.id)).statusCode).toBe(200)
    await inTower(agents.at(-1)!.sessionId)
    return { id: leo.id, session: agents.at(-1)!.sessionId }
  }
  const NEW = 'aaaaaaaa-1111-4222-8333-444455556666'
  const OWN = 'bbbbbbbb-1111-4222-8333-444455556666'
  const from = async (text: string) => (await state()).items.find((i) => i.text === text)!.from
  it('a new session in EverTower’s folder is nobody’s until the user says whose, and can be theirs', async () => {
    const { id, session } = await employed()
    await inTower(NEW)
    expect((await state()).running.map((r) => r.sessionId)).toEqual([NEW])
    agents = agents.filter((a) => a.sessionId !== session)
    await look()
    expect(collector.choicesFor(NEW)!.returning).toMatchObject([{ id, role: 'security auditor', obstacle: null }])
    expect(collector.choicesFor(NEW)!.returning).toHaveLength(1)
  })
  it('EverTower’s own auditor keeps their messages when another project gets one', async () => {
    await inTower(OWN)
    const own = (await call('POST', '/api/people', { sessionId: OWN, name: 'Ben S Tower', role: 'security auditor', photo: '/faces/ben.jpg' })).json<Person>()
    expect(own.repo).toBe('ever-tower')
    const { id, session } = await employed()
    expect(await from(`By ${OWN}`)).toEqual({ type: 'person', personId: own.id })
    expect(await from(`By ${session}`)).toEqual({ type: 'person', personId: id })
    // Only someone from another project needs to hear where theirs is.
    courier.mockClear()
    await write(own.id, { to: [{ personId: own.id, session: 'in a terminal' }] })
    await vi.waitFor(() => expect(courier).toHaveBeenCalled())
    expect(courier.mock.calls.at(-1)![1]).not.toContain('is in the folder')
  })
  it('a session in the audited project with the same agent isn’t theirs', async () => {
    await employed()
    agents = [...agents, { sessionId: NEW, id: 'aaaaaaaa', kind: 'interactive', cwd: news(), name: 'x', pid: 5, status: 'idle' }]
    append(NEW, fx.agentSetting('security-auditor', NEW), fx.closing('There', { sessionId: NEW, cwd: news(), id: 'c-there' }))
    await look()
    expect((await state()).running.map((r) => r.sessionId)).toContain(NEW)
  })
  it('can have a successor from a terminal', async () => {
    const { id, session } = await employed()
    agents = []
    rmSync(file(session, tower()))
    await look()
    expect(JSON.stringify(collector.states().find((s) => s.personId === id)!.lost)).toContain(`claude --add-dir '${news()}' --agent security-auditor`)
    await inTower(NEW)
    expect(collector.choicesFor(NEW)!.successors).toMatchObject([{ id, obstacle: null }])
    const next = (await call('POST', '/api/people', { sessionId: NEW, succeeds: id, name: 'Ben S News', photo: '/faces/ben.jpg' })).json<Person>()
    expect(next).toMatchObject({ repo: 'ever-news', tookOver: { from: id } })
    await write(next.id, { to: [{ personId: next.id, session: 'in a terminal' }] })
    await vi.waitFor(() => expect(courier.mock.calls.at(-1)?.[1]).toContain(`is in the folder ${news()}`))
  })
})

describe('a successor', () => {
  const lostMarina = async () => {
    agents = [{ sessionId: 'old', id: 'aa', kind: 'interactive', cwd: news(), name: 'old one', pid: 1, status: 'idle' }]
    await says('old', 'By old')
    const { id } = (await call('POST', '/api/people', { sessionId: 'old', name: 'Marina R News', role: 'researcher', photo: '/faces/emma.jpg', assignment: { topic: 'Stocks', text: 'Watch the markets.' } })).json<Person>()
    await call('POST', '/api/conversations', { name: 'Marina R News', members: [id], updates: 'none' })
    agents = []
    rmSync(file('old'))
    await look()
    expect(collector.states().find((s) => s.personId === id)!.lost).toBeDefined()
    return id
  }
  it('is met first, and takes over once employed', async () => {
    const old = await lostMarina()
    await call('POST', '/api/conversations', { name: 'Research', members: [old, 'news-worker'], updates: 'none' })
    expect(collector.states().find((s) => s.personId === old)!.canMeetSuccessor).toBe(true)
    const clara = await met({ succeeds: old })
    expect(clara).toMatchObject({ candidate: true, succeeds: old })
    expect((await state()).people.find((p) => p.id === old)!.former).toBeUndefined()
    await write(clara.id)
    await vi.waitFor(() => expect(courier).toHaveBeenCalled())
    expect(courier.mock.calls[0]![1]).toMatch(/take over from Marina R News[\s\S]*Watch the markets\./)
    expect((await employ(clara.id)).statusCode).toBe(200)
    const s = await state()
    expect(s.people.find((p) => p.id === old)!.former).toMatchObject({ by: clara.id })
    expect(s.people.find((p) => p.id === clara.id)).toMatchObject({ tookOver: { from: old, name: 'Marina R News' }, assignment })
    expect(s.people.find((p) => p.id === clara.id)).not.toHaveProperty('succeeds')
    // They keep the conversation they already have, and get the old one's place in groups only.
    expect(s.conversations.filter((c) => c.name === 'Clara R News')).toMatchObject([{ members: [clara.id] }])
    expect(s.conversations.filter((c) => c.name === 'Marina R News')).toMatchObject([{ members: [old] }])
    expect(s.conversations.find((c) => c.name === 'Research')!.members).toEqual([old, 'news-worker', clara.id])
    // Also the place in the ready-made group.
    expect(s.conversations.find((c) => c.id === 'updates')!.members).toContain(clara.id)
    expect(s.items.find((i) => i.text === 'By old')!.from).toEqual({ type: 'person', personId: old })
  })
  it('has the same gender, and there is only one', async () => {
    const old = await lostMarina()
    expect((await meet({ succeeds: old, photo: '/faces/leo.jpg', name: 'Leo R News' })).statusCode).toBe(400)
    expect((await meet({ succeeds: 'news-worker' })).statusCode).toBe(409)
    expect((await meet({ succeeds: old, role: 'worker' })).statusCode).toBe(409)
    await met({ succeeds: old })
    expect((await meet({ succeeds: old, photo: '/faces/julia.jpg', name: 'Julia R News' })).statusCode).toBe(409)
  })
  it('becomes a colleague like any other when the old one is back', async () => {
    const old = await lostMarina()
    const clara = await met({ succeeds: old })
    append('old', fx.agentSetting('researcher', 'old'))
    await look()
    expect((await state()).people.find((p) => p.id === clara.id)).not.toHaveProperty('succeeds')
    expect((await employ(clara.id)).statusCode).toBe(200)
    const s = await state()
    expect(s.people.find((p) => p.id === old)!.former).toBeUndefined()
    expect(s.people.find((p) => p.id === clara.id)!.tookOver).toBeUndefined()
  })
  it('isn’t met here when the settings file gives the old one an agent the role doesn’t have', async () => {
    config = { ...config, people: config.people.map((p) => (p.id === 'news-worker' ? { ...p, agent: 'researcher' } : p)) }
    store = openStore(join(root, 'named.db'), config)
    create()
    agents = [{ sessionId: 'old', id: 'aa', kind: 'interactive', cwd: news(), name: 'old one', pid: 1, status: 'idle' }]
    await says('old', 'By old')
    agents = []
    rmSync(file('old'))
    await look()
    const s = collector.states().find((x) => x.personId === 'news-worker')!
    expect(s.lost).toBeDefined()
    expect(s).not.toHaveProperty('canMeetSuccessor')
    expect((await meet({ succeeds: 'news-worker', role: 'worker' })).statusCode).toBe(409)
  })
  it('who isn’t employed changes nothing', async () => {
    const old = await lostMarina()
    const clara = await met({ succeeds: old })
    expect((await call('DELETE', `/api/candidates/${clara.id}`)).statusCode).toBe(204)
    expect(collector.states().find((s) => s.personId === old)!.lost).toBeDefined()
    expect((await meet({ succeeds: old })).statusCode).toBe(201)
  })
})

describe('a coordinator', () => {
  const CORA = { role: 'coordinator', name: 'Cora', photo: '/faces/emma.jpg', project: '' }
  beforeEach(() => writeFileSync(join(root, '.claude/agents/tower-coordinator.md'), fx.agentFile('tower-coordinator', 'tools: Read, Grep, Glob\n')))
  it('works outside all projects, reads the chosen ones, and keeps that when employed', async () => {
    const response = await meet({ ...CORA, covers: ['ever-news', 'ever-admin'] })
    expect(response.statusCode, response.body).toBe(201)
    const cora = response.json<Person>()
    await look()
    const home = join(root, 'data/coordinator')
    const folders = ['--add-dir', news(), join(root, 'ever-admin')]
    expect(start.mock.calls[0]).toEqual([expect.arrayContaining(folders), home])
    const s = await state()
    expect(s.people.find((p) => p.id === cora.id)).toMatchObject({ covers: ['ever-news', 'ever-admin'] })
    expect(s.projects).not.toContain('coordination')
    append(sessionOf(cora.id), fx.agentSetting('tower-coordinator', sessionOf(cora.id)), fx.closing('Agreed.', { sessionId: sessionOf(cora.id), cwd: home, id: 'c1' }))
    await look()
    const employed = await employ(cora.id)
    expect(employed.statusCode, employed.body).toBe(200)
    expect(start.mock.calls.at(-1)).toEqual([expect.arrayContaining(['--resume', ...folders]), home])
    await vi.waitFor(() => expect(courier).toHaveBeenCalled())
    expect(courier.mock.calls.at(-1)![1]).toContain(`ever-news: ${news()}`)
    expect(courier.mock.calls.at(-1)![1]).toContain('the tasks as they are now')
  })
  it('is briefed by those who are there, when the user wants that', async () => {
    agents = [{ sessionId: 'sw', id: 'aa', kind: 'interactive', cwd: news(), name: 'Build', pid: 1, status: 'idle' }]
    append('sw', fx.userTurn('hi', { sessionId: 'sw', cwd: news() }))
    const cora = await met({ ...CORA, covers: ['ever-news', 'ever-admin'] })
    append(sessionOf(cora.id), fx.agentSetting('tower-coordinator', sessionOf(cora.id)), fx.closing('Agreed.', { sessionId: sessionOf(cora.id), cwd: join(root, 'data/coordinator'), id: 'c1' }))
    await look()
    expect((await employ(cora.id, { briefers: ['news-worker', 'admin-worker', 'nobody'] })).statusCode).toBe(200)
    await vi.waitFor(() => expect(courier.mock.calls.map(([to]) => to)).toEqual(expect.arrayContaining(['Build', 'Cora'])))
    const to = (name: string) => courier.mock.calls.find(([n]) => n === name)![1]
    expect(to('Build')).toMatch(/Cora is new here, as the coordinator for ever-news and ever-admin[\s\S]*send_message/)
    expect(to('Cora')).toMatch(/Sam W News will brief you in the next minutes[\s\S]*Alex W Admin can’t be reached/)
  })
  it('needs at least one project that exists', async () => {
    expect((await meet(CORA)).statusCode).toBe(400)
    expect((await meet({ ...CORA, covers: ['nowhere'] })).statusCode).toBe(404)
    expect(start).not.toHaveBeenCalled()
  })
})

describe('a shared liaison', () => {
  const VERA = { role: 'shared liaison', name: 'Vera', photo: '/faces/emma.jpg', project: '' }
  beforeEach(() => writeFileSync(join(root, '.claude/agents/tower-shared-liaison.md'), fx.agentFile('tower-shared-liaison', 'tools: Read, Grep, Glob\n')))
  it('works in the folder of its group, reads its projects, and is the only one there', async () => {
    store.saveGroup({ id: 'g1', name: 'API', projects: ['ever-news', 'ever-admin'], at: '2026-12-30T10:00:00.000Z' })
    const response = await meet({ ...VERA, group: 'g1' })
    expect(response.statusCode, response.body).toBe(201)
    expect(start.mock.calls[0]).toEqual([expect.arrayContaining(['--add-dir', news(), join(root, 'ever-admin')]), join(root, 'data/groups/g1')])
    const s = await state()
    expect(s.people.find((p) => p.name === 'Vera')).toMatchObject({ repo: 'group-g1', covers: ['ever-news', 'ever-admin'] })
    expect(s.projects.some((p) => p.startsWith('group-') || p === 'g1')).toBe(false)
    expect((await meet({ ...VERA, name: 'Iris', photo: '/faces/julia.jpg', group: 'g1' })).statusCode).toBe(409)
  })
  it('needs a group', async () => {
    expect((await meet(VERA)).statusCode).toBe(400)
    expect(start).not.toHaveBeenCalled()
  })
})

describe('with colleagues', () => {
  const SAM = 'news-worker'
  const sam = { sessionId: 'sam', id: 'sam', kind: 'interactive', cwd: '', name: 'Build', pid: 5, status: 'idle' }
  let n = 0
  /** The session reads what it was sent last, and answers it. */
  const reads = async (session: string, name: string, answer: string) => {
    const index = courier.mock.calls.findLastIndex(([to]) => to === name)
    const text = courier.mock.calls[index]![1]
    const at = (ms: number) => new Date(Date.now() + ms).toISOString()
    append(session, fx.received(text, { sessionId: session, cwd: news(), name: 'EverTower', msgId: `m${index + 1}`, at: at(1) }), fx.closing(answer, { sessionId: session, cwd: news(), id: `a${++n}`, at: at(3) }))
    await new Promise((done) => setTimeout(done, 10))
    await look()
    meetings.look()
    await new Promise((done) => setTimeout(done, 10))
  }
  const begin = async () => {
    agents = [{ ...sam, cwd: news() }]
    append('sam', fx.userTurn('hi', { sessionId: 'sam', cwd: news(), at: '2026-01-01T00:00:00.000Z' }))
    await look()
    const clara = await met({ guests: [SAM] })
    meetings.look()
    await vi.waitFor(() => expect(courier).toHaveBeenCalled())
    return { clara, session: sessionOf(clara.id), chat: (await state()).conversations.find((c) => c.members.includes(clara.id))! }
  }
  it('brings the introduction to the candidate, and a question back to the colleague', async () => {
    const { clara, session, chat } = await begin()
    expect(chat.members).toEqual([clara.id, SAM])
    expect(courier.mock.calls.map(([to]) => to)).toEqual(['Build'])
    await reads('sam', 'Build', 'We need weather data.')
    await vi.waitFor(() => expect(courier).toHaveBeenCalledTimes(2))
    expect(courier.mock.calls[1]).toEqual([CLARA.name, expect.stringMatching(/^MESSAGE FROM A COLLEAGUE: Sam W News[\s\S]*not from me[\s\S]*> We need weather data\.[\s\S]*never my approval[\s\S]*not employed yet/)])
    await reads(session, CLARA.name, 'Understood. @Sam for which cities?')
    await vi.waitFor(() => expect(courier).toHaveBeenCalledTimes(3))
    expect(courier.mock.calls[2]).toEqual(['Build', expect.stringMatching(/^MESSAGE FROM A COLLEAGUE: Clara R News[\s\S]*> Understood\. @Sam for which cities\?[\s\S]*Don’t start or change any work/)])
    // A question to a colleague doesn't wait for the user.
    const question = async () => (await state()).items.find((i) => i.text.includes('for which cities'))!
    expect((await question()).forYou).toBeNull()
    await reads('sam', 'Build', 'Ten big ones.')
    // Nothing appears twice, and everything in this conversation.
    const said = (await state()).items.filter((i) => i.chat === chat.id && i.from.type === 'person').map((i) => i.text)
    expect(said).toEqual(['We need weather data.', 'Understood. @Sam for which cities?', 'Ten big ones.'])
    expect((await state()).items.filter((i) => i.via === 'message')).toEqual([])
  })
  it('sends a message of the user to all of them, with what each hasn’t seen', async () => {
    const { clara, chat } = await begin()
    await reads('sam', 'Build', 'We need weather data.')
    await vi.waitFor(() => expect(courier).toHaveBeenCalledTimes(2))
    expect((await write(clara.id, { text: 'For ten cities', chat: chat.id })).statusCode).toBe(202)
    await vi.waitFor(() => expect(courier).toHaveBeenCalledTimes(3))
    expect((await write(clara.id, { to: [{ personId: clara.id, session: CLARA.name }, { personId: SAM, session: 'Build' }], text: 'All clear?', chat: chat.id })).statusCode).toBe(202)
    await vi.waitFor(() => expect(courier).toHaveBeenCalledTimes(5))
    const last = new Map(courier.mock.calls.slice(3).map(([to, text]) => [to, text]))
    expect(last.get('Build')).toMatch(/All clear\?[\s\S]*I wrote to Clara R News, not to you:\n> For ten cities/)
    expect(last.get(CLARA.name)).not.toContain('For ten cities')
    // Not outside their conversation.
    expect((await write(clara.id, { to: [{ personId: clara.id, session: CLARA.name }, { personId: SAM, session: 'Build' }] })).statusCode).toBe(409)
  })
  it('what a colleague says later, about other work, stays out of it', async () => {
    const { clara, chat } = await begin()
    await reads('sam', 'Build', 'We need weather data.')
    await vi.waitFor(() => expect(courier).toHaveBeenCalledTimes(2))
    append('sam', fx.closing('The secret project is done.', { sessionId: 'sam', cwd: news(), id: 'later', at: new Date(Date.now() + 50).toISOString() }))
    await look()
    const later = (await state()).items.find((i) => i.text.includes('secret project'))!
    expect(later.chat ?? null).toBeNull()
    await write(clara.id, { text: 'And?', chat: chat.id })
    await vi.waitFor(() => expect(courier).toHaveBeenCalledTimes(3))
    expect(courier.mock.calls[2]![1]).not.toContain('secret project')
    // The same once the candidate is employed.
    expect((await employ(clara.id)).statusCode).toBe(200)
    expect((await state()).items.find((i) => i.text.includes('secret project'))!.chat ?? null).toBeNull()
  })
  it('while messages between agents are paused, only the user’s own words come along', async () => {
    const { clara, chat } = await begin()
    await reads('sam', 'Build', 'We need weather data.')
    await vi.waitFor(() => expect(courier).toHaveBeenCalledTimes(2))
    await reads(sessionOf(clara.id), CLARA.name, 'Understood.')
    store.setMailPaused(true)
    await write(SAM, { to: [{ personId: SAM, session: 'Build' }], text: 'And?', chat: chat.id })
    await vi.waitFor(() => expect(courier).toHaveBeenCalledTimes(3))
    expect(courier.mock.calls[2]![1]).not.toContain('Understood.')
  })
  it('a question to the user still waits for them', async () => {
    const { session } = await begin()
    await reads('sam', 'Build', 'We need weather data.')
    await vi.waitFor(() => expect(courier).toHaveBeenCalledTimes(2))
    await reads(session, CLARA.name, '@Sam for which cities? And by when do you need it?')
    expect((await state()).items.find((i) => i.text.includes('by when'))!.forYou).toBe('open')
  })
  it('can be changed later, only to colleagues', async () => {
    const clara = await met()
    const put = (people: string[]) => call('PUT', `/api/candidates/${clara.id}/guests`, { people })
    const members = async () => (await state()).conversations.find((c) => c.members.includes(clara.id))!.members
    expect((await put([SAM, 'news-liaison'])).statusCode).toBe(204)
    expect(await members()).toEqual([clara.id, SAM, 'news-liaison'])
    expect((await put(['news-liaison'])).statusCode).toBe(204)
    expect(await members()).toEqual([clara.id, 'news-liaison'])
    for (const wrong of [['nobody'], [clara.id]]) expect((await put(wrong)).statusCode).toBe(400)
    expect((await call('PUT', '/api/candidates/x/guests', { people: [] })).statusCode).toBe(404)
  })
  it('leave the conversation when the candidate is employed', async () => {
    const { clara, chat } = await begin()
    expect((await employ(clara.id)).statusCode).toBe(200)
    expect((await state()).conversations.find((c) => c.id === chat.id)!.members).toEqual([clara.id])
    expect(store.guests(clara.id)).toEqual([])
    await vi.waitFor(() => expect(store.facts().outgoing.find((o) => o.to === clara.id)).toMatchObject({ chat: chat.id }))
  })
  it('the conversation disappears when the candidate isn’t employed', async () => {
    const { clara, chat } = await begin()
    await vi.waitFor(async () => expect((await call('DELETE', `/api/candidates/${clara.id}`)).statusCode).toBe(204))
    expect((await state()).conversations.some((c) => c.id === chat.id)).toBe(false)
    expect(store.guests(clara.id)).toEqual([])
  })
})
