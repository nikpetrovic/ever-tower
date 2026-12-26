import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createCollector } from '../../src/server/collector.ts'
import type { Config } from '../../src/server/config.ts'
import { buildServer } from '../../src/server/http.ts'
import { createOutbox } from '../../src/server/outbox.ts'
import type { PiRole, PiSession } from '../../src/server/piLink.ts'
import { openStore } from '../../src/server/store.ts'
import type { Store } from '../../src/server/store.ts'
import type { Person, SessionChoices, TowerState } from '../../src/shared/types.ts'
import { piConfig } from '../config.ts'
import * as fx from '../fixtures.ts'

const MARINA = { name: 'Marina R News', role: 'researcher', photo: '/faces/emma.jpg' }
const CLARA = { name: 'Clara R News', role: 'researcher', photo: '/faces/clara.jpg' }
let root: string, config: Config, store: Store, collector: ReturnType<typeof createCollector>, app: ReturnType<typeof buildServer>
let agents: { sessionId: string }[], inPi: PiSession[]
const courier = vi.fn(async (_to: string, _text: string) => ({ ok: true as const, msgId: 'c', exact: true }))
const setPiRole = vi.fn(async (sessionId: string, role: PiRole | null) => {
  inPi = inPi.map((s) => (s.sessionId === sessionId ? { ...s, role: role && { name: role.name, print: role.print } } : s))
  return true
})

const news = () => join(root, 'ever-news')
const call = (method: 'GET' | 'POST' | 'DELETE' | 'PATCH', url: string, payload?: object) => app.inject({ method, url, payload, headers: { host: 'localhost:4317' } })
const state = async () => (await call('GET', '/api/state')).json<TowerState>()
const look = async () => { collector.tick(); await collector.refreshStates() }
const choices = async (id: string) => (await call('GET', `/api/sessions/${id}`)).json<SessionChoices>()
const of = (id: string) => collector.states().find((s) => s.personId === id)
const from = async (text: string) => { const f = (await state()).items.find((i) => i.text === text)?.from; return f?.type === 'person' ? f.personId : f?.type }
const personOf = async (id: string) => (await state()).people.find((p) => p.id === id)
const claudeFile = (sessionId: string, cwd = news()) => join(root, '.claude/projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'), `${sessionId}.jsonl`)
const append = (file: string, ...lines: string[]) => { mkdirSync(join(file, '..'), { recursive: true }); appendFileSync(file, lines.map((l) => `${l}\n`).join('')) }
/** Opens a session in Claude Code that has said "By <id>". */
const open = async (id: string, agent: string | null = 'researcher', o: { cwd?: string; at?: string; text?: string } = {}) => {
  const cwd = o.cwd ?? news()
  append(claudeFile(id, cwd), ...(agent ? [fx.agentSetting(agent, id)] : []), fx.closing(o.text ?? `By ${id}`, { sessionId: id, cwd, id: `c-${id}`, ...(o.at && { at: o.at }) }))
  agents = [...agents, { sessionId: id, cwd, name: `${id} session`, pid: 1, status: 'idle' } as { sessionId: string }]
  await look()
}
const closeAll = async () => { agents = []; inPi = []; await look() }
const start = () => {
  collector = createCollector({ config, store, listAgents: async () => JSON.stringify(agents), listPi: async () => inPi, setPiRole })
    app = buildServer({ config, store, collector, outbox: createOutbox({ store, courier, pi: { send: async () => ({ ok: true, msgId: 'm', exact: true }) }, states: collector.states, onChange: collector.outgoingChanged }) })
}
const restart = () => { store.close(); store = openStore(join(root, 'tower.db'), config); start() }

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'tower-'))
  config = {
    ...piConfig, claudeDir: join(root, '.claude'), dataDir: join(root, 'data'), repos: piConfig.repos.map((r) => ({ ...r, path: join(root, r.name) })),
    pi: { dir: join(root, '.pi'), linkDir: join(root, 'link'), people: [{ path: root, person: 'max' }] },
  }
  mkdirSync(join(root, '.claude/projects'), { recursive: true })
  mkdirSync(join(root, '.claude/agents'))
  mkdirSync(join(root, '.pi/agent/sessions'), { recursive: true })
  for (const name of ['researcher', 'ever-news-liaison']) writeFileSync(join(root, `.claude/agents/${name}.md`), fx.agentFile(name))
  agents = []
  inPi = []
  store = openStore(join(root, 'tower.db'), config)
  start()
})

/** Marina, whose closed session has the ID "old". */
const marina = async () => {
  await open('old')
  const person = (await call('POST', '/api/people', { sessionId: 'old', ...MARINA })).json<Person>()
  await closeAll()
  return person
}

const OTTO = { name: 'Leo R News', role: 'researcher', photo: '/faces/leo.jpg' }
const add = (sessionId: string, person: object) => call('POST', '/api/people', { sessionId, ...person })
/** Three researchers in ever-news, each with an open session. */
const three = async () => {
  const first = await marina()
  await open('old')
  await open('s2')
  const second = (await add('s2', CLARA)).json<Person>()
  await open('s3')
  const third = (await add('s3', OTTO)).json<Person>()
  return [first, second, third].map((p) => p.id)
}
const weather = { topic: 'Weather API', text: 'Find a weather API.\nWorldwide, and free for commercial use.' }

describe('several people with the same role', () => {
  it('a second session of someone can be given to someone new with the same role', async () => {
    const { id } = await marina()
    await open('s2')
    expect(await from('By s2')).toBe(id)
    const { owner, roles } = await choices('s2')
    expect(owner).toBe('Marina R News')
    expect(roles.find((r) => r.name === 'researcher')).toMatchObject({ obstacle: null })
    const clara = (await add('s2', CLARA)).json<Person>()
    expect(clara).toMatchObject({ repo: 'ever-news', role: 'researcher' })
    expect([await from('By old'), await from('By s2')]).toEqual([id, clara.id])
    expect(of(clara.id)).toMatchObject({ status: 'idle' })
    expect(of(clara.id)).not.toHaveProperty('roleProblem')
    expect(of(id)!.asleep!.sessionId).toBe('old')
  })
  it('the only session of someone stays theirs, and the page says how to start someone new', async () => {
    await marina()
    await open('old')
    const { obstacle } = (await choices('old')).roles.find((r) => r.name === 'researcher')!
    expect(obstacle!.reason).toMatch(/stays Marina R News’s: it is the only one/)
    expect(obstacle!.ways[0]!.steps[0]!.command).toBe(`cd '${news()}' && claude --agent researcher`)
    expect((await add('old', CLARA)).statusCode).toBe(404)
  })
  it('a session the user has given to someone is not given away again', async () => {
    const [, second] = await three()
    expect((await choices('s2')).owner).toBe('Clara R News')
    expect((await add('s2', { ...CLARA, name: 'Mia', photo: '/faces/mia.jpg' })).statusCode).toBe(404)
    expect(await from('By s2')).toBe(second)
  })
  it('a session stays theirs once the user has written to them there', async () => {
    await marina()
    await open('s2')
    const id = (await state()).people.find((p) => p.name === MARINA.name)!.id
    courier.mockResolvedValueOnce({ ok: true, msgId: 'm-q', exact: true })
    await call('POST', '/api/messages', { id: crypto.randomUUID(), to: [{ personId: id, session: 's2 session' }], text: 'Question for Marina', urgent: false, answers: null })
    const refused = async () => (await choices('s2')).roles.find((r) => r.name === 'researcher')!.obstacle!.reason
    expect(await refused()).toMatch(/written to them there/)
    append(claudeFile('s2'), fx.received('Question for Marina', { name: 'EverTower', sessionId: 's2', cwd: news(), msgId: 'm-q' }))
    await look()
    expect(await refused()).toMatch(/written to them there/)
    expect((await add('s2', CLARA)).statusCode).toBe(404)
  })
  it('a session stays theirs when it is the only one they can still go on in', async () => {
    const { id } = await marina()
    await open('s2')
    rmSync(claudeFile('old'))
    expect((await choices('s2')).roles.find((r) => r.name === 'researcher')!.obstacle).not.toBeNull()
    expect((await add('s2', CLARA)).statusCode).toBe(404)
    expect(of(id)).not.toHaveProperty('lost')
  })
  it('messages never mix, also after a restart', async () => {
    const ids = await three()
    const who = async () => [await from('By old'), await from('By s2'), await from('By s3')]
    expect(await who()).toEqual(ids)
    append(claudeFile('s2'), fx.closing('More', { sessionId: 's2', cwd: news(), id: 'c-more' }))
    restart()
    await look()
    expect([...await who(), await from('More')]).toEqual([...ids, ids[1]])
    expect(new Set(ids).size).toBe(3)
  })
  it('a new session is nobody’s until the user says who it is', async () => {
    const [first, second] = await three()
    await closeAll()
    await open('s4')
    expect((await state()).running.map((r) => r.sessionId)).toEqual(['s4'])
    expect(await from('By s4')).toBeUndefined()
    expect((await choices('s4')).returning.map((r) => r.id)).toEqual(expect.arrayContaining([first, second]))
    expect((await call('POST', `/api/people/${second}/sessions`, { sessionId: 's4' })).statusCode).toBe(204)
    expect(await from('By s4')).toBe(second)
    expect(await from('By old')).toBe(first)
  })
  it('a worker of the settings file can have a colleague too', async () => {
    await open('w1', null)
    await open('w2', null)
    const leo = (await add('w2', { name: 'Leo W News', role: 'worker', photo: '/faces/leo.jpg' })).json<Person>()
    expect([await from('By w1'), await from('By w2')]).toEqual(['news-worker', leo.id])
    await open('w1b', null)
    expect(await from('By w1b')).toBeUndefined()
  })
  it('when one of two is lost, a new session isn’t the other’s, and a successor can take over', async () => {
    const { id } = await marina()
    await open('s2')
    const clara = (await add('s2', CLARA)).json<Person>()
    await closeAll()
    rmSync(claudeFile('old'))
    await look()
    expect(of(id)).toHaveProperty('lost')
    await open('s3')
    expect(await from('By s3')).toBeUndefined()
    expect((await choices('s3')).successors.map((s) => s.id)).toEqual([id])
    expect(await from('By s2')).toBe(clara.id)
  })
  it('a note a second worker writes is theirs, not the liaison’s', async () => {
    await open('nl', 'ever-news-liaison')
    await open('w1', null)
    await open('w2', null)
    const leo = (await add('w2', { name: 'Leo W News', role: 'worker', photo: '/faces/leo.jpg' })).json<Person>()
    mkdirSync(join(news(), '.claude/liaison'), { recursive: true })
    const inbox = join(news(), '.claude/liaison/inbox.md')
    writeFileSync(inbox, '## For information\n- Old\n')
    await look()
    append(claudeFile('w2'), fx.toolUse('Edit', { file_path: inbox }, { sessionId: 'w2', cwd: news(), at: new Date().toISOString() }))
    writeFileSync(inbox, '## For information\n- Old\n- From the second worker\n')
    await look()
    expect(await from('From the second worker')).toBe(leo.id)
  })
  it('a name two agents share leads to nobody by itself', async () => {
    await three()
    append(claudeFile('w'), fx.sent('researcher', 'Which one?', { sessionId: 'w', cwd: news(), id: 'q' }))
    await look()
    expect((await state()).items.find((i) => i.text === 'Which one?')!.to).toEqual({ type: 'outside', name: 'researcher' })
  })
})

describe('an assignment', () => {
  const change = (id: string, assignment: object) => call('PATCH', `/api/people/${id}`, { assignment })
  const write = async (id: string, session: string, o: object = {}) => {
    const { randomUUID } = await import('node:crypto')
    await call('POST', '/api/messages', { id: randomUUID(), to: [{ personId: id, session }], text: 'Hello', urgent: false, answers: null, ...o })
    return courier.mock.calls.at(-1)![1]
  }
  it('is given when someone is added, or later, also to someone of the settings file', async () => {
    await open('old')
    const { id } = (await add('old', { ...MARINA, assignment: weather })).json<Person>()
    expect(await personOf(id)).toMatchObject({ assignment: { ...weather, at: expect.any(String) } })
    expect((await change('news-worker', { topic: '', text: 'Fix bugs.' })).statusCode).toBe(200)
    restart()
    expect((await personOf('news-worker'))!.assignment).toMatchObject({ topic: '', text: 'Fix bugs.' })
    expect((await personOf(id))!.assignment).toMatchObject(weather)
  })
  it('reaches the agent with the next message, and again when it changes', async () => {
    const [id] = await three()
    await change(id!, weather)
    const first = await write(id!, 'old session')
    expect(first).toContain('Your assignment, “Weather API”')
    expect(first).toContain(weather.text)
    expect(await write(id!, 'old session')).toBe('Hello')
    await change(id!, { topic: 'Stock markets', text: 'Compare stock APIs.' })
    expect(await write(id!, 'old session')).toContain('Compare stock APIs.')
    await change(id!, { topic: '', text: '' })
    expect(await write(id!, 'old session')).toMatch(/no assignment now.*no longer counts/)
  })
  it('tells colleagues only the topic', async () => {
    const [id, second] = await three()
    await change(id!, weather)
    const text = await write(second!, 's2 session')
    expect(text).toContain('Marina R News (researcher in ever-news, Weather API)')
    expect(text).not.toContain('Worldwide')
  })
  it('is the successor’s too', async () => {
    const { id } = await marina()
    await change(id, weather)
    rmSync(claudeFile('old'))
    await look()
    await open('s2')
    const clara = (await add('s2', { name: CLARA.name, photo: CLARA.photo, succeeds: id })).json<Person>()
    expect((await personOf(clara.id))!.assignment).toMatchObject(weather)
  })
  it('of someone who was removed is offered again when they come back', async () => {
    const { id } = await marina()
    await change(id, weather)
    await call('DELETE', `/api/people/${id}`)
    await open('old')
    expect((await choices('old')).before).toMatchObject({ isTheirs: true, assignment: weather })
    expect((await add('old', { ...MARINA, assignment: { topic: '', text: '' } })).json()).toMatchObject({ id, assignment: { topic: '', text: '' } })
  })
  it('has limits, and nobody former or unknown gets one', async () => {
    expect((await change('news-worker', { topic: 'x'.repeat(61), text: '' })).statusCode).toBe(400)
    expect((await change('news-worker', { topic: 'x', text: 'x'.repeat(4001) })).statusCode).toBe(400)
    expect((await change('news-worker', { topic: 'a\nb', text: '' })).statusCode).toBe(400)
    expect((await change('nobody', weather)).statusCode).toBe(404)
  })
})
