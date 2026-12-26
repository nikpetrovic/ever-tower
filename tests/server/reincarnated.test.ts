import { appendFileSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createCollector } from '../../src/server/collector.ts'
import type { Config } from '../../src/server/config.ts'
import { buildServer } from '../../src/server/http.ts'
import { createOutbox } from '../../src/server/outbox.ts'
import { piFolderName } from '../../src/server/pi.ts'
import type { PiRole, PiSession } from '../../src/server/piLink.ts'
import { comesBack } from '../../src/server/roster.ts'
import { openStore } from '../../src/server/store.ts'
import type { Store } from '../../src/server/store.ts'
import type { Conversation, Person, SessionChoices, TowerState } from '../../src/shared/types.ts'
import { piConfig } from '../config.ts'
import * as fx from '../fixtures.ts'
import * as pi from '../piFixtures.ts'

const MARINA = { name: 'Marina R News', role: 'researcher', photo: '/faces/emma.jpg' }
const CLARA = { name: 'Clara R News', role: 'researcher', photo: '/faces/clara.jpg' }
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])
let root: string, config: Config, store: Store, collector: ReturnType<typeof createCollector>, app: ReturnType<typeof buildServer>
let agents: { sessionId: string }[], inPi: PiSession[]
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
const piFile = (sessionId: string, cwd = news()) => join(root, '.pi/agent/sessions', piFolderName(cwd), `2026-01-02T10-00-00-000Z_${sessionId}.jsonl`)
const append = (file: string, ...lines: string[]) => { mkdirSync(join(file, '..'), { recursive: true }); appendFileSync(file, lines.map((l) => `${l}\n`).join('')) }
/** Opens a session in Claude Code that has said "By <id>". */
const open = async (id: string, agent: string | null = 'researcher', o: { cwd?: string; at?: string; text?: string } = {}) => {
  const cwd = o.cwd ?? news()
  append(claudeFile(id, cwd), ...(agent ? [fx.agentSetting(agent, id)] : []), fx.closing(o.text ?? `By ${id}`, { sessionId: id, cwd, id: `c-${id}`, ...(o.at && { at: o.at }) }))
  agents = [...agents, { sessionId: id, cwd, name: `${id} session`, pid: 1, status: 'idle' } as { sessionId: string }]
  await look()
}
const openPi = async (id: string, cwd = news()) => {
  append(piFile(id, cwd), ...(existsSync(piFile(id, cwd)) ? [] : [pi.header(id, { cwd })]), pi.answer(`By ${id}`))
  inPi = [...inPi, pi.open(id, cwd, { name: `${id} session` })]
  await look()
}
const closeAll = async () => { agents = []; inPi = []; await look() }
const succeed = (sessionId: string, succeeds: string, o: object = {}) => call('POST', '/api/people', { sessionId, succeeds, ...CLARA, ...o })
const start = () => {
  collector = createCollector({ config, store, listAgents: async () => JSON.stringify(agents), listPi: async () => inPi, setPiRole })
  const courier = async () => ({ ok: true as const, msgId: 'c', exact: true })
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
const lostMarina = async () => {
  const person = await marina()
  rmSync(claudeFile('old'))
  await look()
  return person
}

describe('someone is lost', () => {
  it('when the history of the last session in Claude Code is gone', async () => {
    const { id } = await marina()
    expect(of(id)).not.toHaveProperty('lost')
    expect(of(id)).toHaveProperty('asleep')
    rmSync(claudeFile('old'))
    await look()
    expect(of(id)!.lost).toMatchObject({ reason: expect.stringMatching(/Marina R News can’t come back/), ways: [{ steps: [{ command: `cd '${news()}' && claude --agent researcher` }, { text: expect.stringMatching(/Who is it\?/) }] }] })
    for (const key of ['asleep', 'restart', 'roleProblem']) expect(of(id)).not.toHaveProperty(key)
    expect(await from('By old')).toBe(id)
  })
  it('when the history of the last session in pi is gone', async () => {
    await openPi('p1')
    const { file } = (await choices('p1')).roles.find((r) => r.name === 'researcher')!
    const { id } = (await call('POST', '/api/people', { sessionId: 'p1', print: file!.print, ...MARINA })).json<Person>()
    await closeAll()
    expect(of(id)).not.toHaveProperty('lost')
    rmSync(piFile('p1'))
    await look()
    expect(of(id)!.lost!.ways[0]!.steps[0]!.command).toBe(`cd '${news()}' && pi`)
    expect(of(id)).not.toHaveProperty('restart')
  })
  it('but not for any other reason', async () => {
    const { id } = await marina()
    // Moved by Claude Code to another folder, or everything unreadable for a moment.
    mkdirSync(join(root, '.claude/projects/elsewhere'))
    renameSync(claudeFile('old'), join(root, '.claude/projects/elsewhere/old.jsonl'))
    await look()
    expect(of(id)).not.toHaveProperty('lost')
    renameSync(join(root, '.claude/projects'), join(root, '.claude/away'))
    await look()
    expect(of(id)).not.toHaveProperty('lost')
    renameSync(join(root, '.claude/away'), join(root, '.claude/projects'))
    // The role's file is another problem, with its own steps.
    rmSync(join(root, '.claude/agents/researcher.md'))
    await look()
    expect(of(id)).not.toHaveProperty('lost')
    // Someone who never had a session has lost nothing.
    expect(of('admin-worker')).not.toHaveProperty('lost')
  })
  it('not while a session is open, and not any more when the history is back', async () => {
    const { id } = await marina()
    await open('new', 'researcher', { at: '2026-02-01T10:00:00.000Z' })
    expect(await from('By new')).toBe(id)
    rmSync(claudeFile('new'))
    await look()
    expect(of(id)).not.toHaveProperty('lost')
    renameSync(claudeFile('old'), claudeFile('kept'))
    await closeAll()
    expect(of(id)).toHaveProperty('lost')
    renameSync(claudeFile('kept'), claudeFile('new'))
    await look()
    expect(of(id)).not.toHaveProperty('lost')
    await open('newer')
    expect(await from('By newer')).toBe(id)
  })
  it('a new session with the same agent is nobody’s until the user says who it is, also after a restart', async () => {
    const { id } = await lostMarina()
    restart()
    await look()
    await open('new')
    expect((await state()).running).toMatchObject([{ sessionId: 'new' }])
    expect(await from('By new')).toBeUndefined()
    const { returning, successors } = await choices('new')
    expect(returning.map((p) => p.id)).not.toContain(id)
    expect(successors).toMatchObject([{ id, name: MARINA.name, role: 'researcher', isMan: false, obstacle: null }])
    expect((await call('POST', `/api/people/${id}/sessions`, { sessionId: 'new' })).statusCode).toBe(409)
  })
  it('notices it at the start too, before reading what is new', async () => {
    const { id } = await marina()
    rmSync(claudeFile('old'))
    append(claudeFile('new'), fx.agentSetting('researcher', 'new'), fx.closing('By new', { sessionId: 'new', cwd: news(), id: 'c-new', at: '2026-03-01T10:00:00.000Z' }))
    agents = [{ sessionId: 'new', cwd: news(), name: 'new session', pid: 1, status: 'idle' } as { sessionId: string }]
    restart()
    await collector.start()
    await vi.waitFor(() => expect(of(id)).toHaveProperty('lost'))
    await vi.waitFor(async () => expect((await state()).running).toMatchObject([{ sessionId: 'new' }]))
    collector.stop()
    expect(await from('By new')).toBeUndefined()
  })
  it('isn’t lost when she went on in another session before the old one was deleted, while EverTower was off', async () => {
    const { id } = await marina()
    rmSync(claudeFile('old'))
    append(claudeFile('new'), fx.agentSetting('researcher', 'new'), fx.closing('By new', { sessionId: 'new', cwd: news(), id: 'c-new', at: '2026-01-10T10:00:00.000Z' }))
    restart()
    await collector.start()
    collector.stop()
    await look()
    expect(of(id)).not.toHaveProperty('lost')
    expect(await from('By new')).toBe(id)
  })
  it('is noticed at the start also when Claude Code doesn’t answer', async () => {
    const { id } = await marina()
    rmSync(claudeFile('old'))
    append(claudeFile('new'), fx.agentSetting('researcher', 'new'), fx.closing('By new', { sessionId: 'new', cwd: news(), id: 'c-new', at: '2026-03-01T10:00:00.000Z' }))
    store.close()
    store = openStore(join(root, 'tower.db'), config)
    collector = createCollector({ config, store, listAgents: async () => { throw new Error('no answer') } })
    await collector.start()
    collector.stop()
    expect(store.config().people.find((p) => p.id === id)).toMatchObject({ lost: true })
    expect(collector.items().find((i) => i.text === 'By new')).toBeUndefined()
  })
  it('whoever came instead keeps their messages when the history is back', async () => {
    const { id } = await marina()
    renameSync(claudeFile('old'), join(root, 'kept'))
    await look()
    await open('new')
    const clara = (await call('POST', '/api/people', { sessionId: 'new', ...CLARA })).json<Person>()
    renameSync(join(root, 'kept'), claudeFile('old'))
    await look()
    expect(of(id)).not.toHaveProperty('lost')
    expect([await from('By old'), await from('By new')]).toEqual([id, clara.id])
  })
  it('says what is missing when the role has no file any more', async () => {
    const { id } = await lostMarina()
    rmSync(join(root, '.claude/agents/researcher.md'))
    await look()
    expect(JSON.stringify(of(id)!.lost)).toMatch(/researcher\.md/)
    expect(JSON.stringify(of(id)!.lost)).not.toContain('claude --agent')
  })
  it('gives no command for a session in the other tool whose history is gone', async () => {
    const { id } = await marina()
    await openPi('p1')
    const { file } = (await choices('p1')).returning.find((p) => p.id === id)!
    await call('POST', `/api/people/${id}/sessions`, { sessionId: 'p1', print: file!.print })
    expect(of(id)).toHaveProperty('restartElsewhere')
    rmSync(claudeFile('old'))
    await look()
    expect(of(id)).not.toHaveProperty('restartElsewhere')
    expect(of(id)).not.toHaveProperty('lost')
  })
})

describe('the successor', () => {
  it('is a new person with the same work, and the old one keeps the past', async () => {
    const { id } = await marina()
    await call('PATCH', `/api/people/${id}`, { character: 'Loves tea.' })
    const chat = (await call('POST', '/api/conversations', { name: MARINA.name, members: [id], updates: 'none' })).json<Conversation>()
    rmSync(claudeFile('old'))
    await look()
    await open('new')
    const response = await succeed('new', id, { role: undefined })
    expect(response.statusCode).toBe(201)
    const clara = response.json<Person>()
    expect(clara.id).not.toBe(id)
    expect(clara).toMatchObject({ name: CLARA.name, photo: CLARA.photo, role: 'researcher', repo: 'ever-news', character: 'Loves tea.', added: true, tookOver: { from: id, name: MARINA.name, at: expect.any(String) } })
    expect(await personOf(id)).toMatchObject({ name: MARINA.name, photo: MARINA.photo, former: { by: clara.id, name: CLARA.name, at: clara.tookOver!.at } })
    expect([await from('By old'), await from('By new')]).toEqual([id, clara.id])
    expect(of(id)).toBeUndefined()
    expect(of(clara.id)).toMatchObject({ status: 'idle', sessions: ['new session'] })
    const { conversations, running } = await state()
    expect(running).toEqual([])
    // A conversation named after the old person is the new one's from now on.
    expect(conversations.find((c) => c.id === chat.id)).toMatchObject({ name: CLARA.name, members: [id, clara.id] })
    restart()
    await look()
    expect([await from('By old'), await from('By new')]).toEqual([id, clara.id])
    expect(await personOf(clara.id)).toMatchObject({ tookOver: { from: id } })
    await open('newest')
    expect(await from('By newest')).toBe(clara.id)
  })
  it('gets the messages from then on; the old person can’t be written to, changed or removed', async () => {
    const { id } = await lostMarina()
    await open('new')
    const clara = (await succeed('new', id)).json<Person>()
    const write = (to: string) => call('POST', '/api/messages', { id: crypto.randomUUID(), to: [{ personId: to, session: 'new session' }], text: 'Go on', urgent: false, answers: null })
    expect((await write(clara.id)).statusCode).toBe(202)
    expect((await write(id)).statusCode).toBe(400)
    expect((await call('PATCH', `/api/people/${id}`, { name: 'X' })).statusCode).toBe(404)
    expect((await call('DELETE', `/api/people/${id}`)).statusCode).toBe(404)
    expect((await call('POST', '/api/conversations', { name: 'x', members: [id], updates: 'none' })).statusCode).toBe(400)
    // What the old person asked can't be answered any more.
    expect((await state()).items.filter((i) => i.from.type === 'person' && i.from.personId === id && i.forYou === 'open')).toEqual([])
  })
  it('has another photo of the same gender, which nobody has ever had', async () => {
    const { id } = await lostMarina()
    await open('new')
    expect((await succeed('new', id, { photo: MARINA.photo })).json()).toMatchObject({ message: expect.stringMatching(/already/) })
    expect((await succeed('new', id, { photo: '/faces/ben.jpg' })).json()).toMatchObject({ message: expect.stringMatching(/woman/) })
    expect((await succeed('new', id, { name: MARINA.name })).statusCode).toBe(409)
    expect((await succeed('new', 'admin-worker')).statusCode).toBe(409)
    expect((await succeed('new', id)).statusCode).toBe(201)
  })
  it('can have a successor too', async () => {
    const { id } = await lostMarina()
    await open('new')
    const clara = (await succeed('new', id)).json<Person>()
    await closeAll()
    rmSync(claudeFile('new'))
    await look()
    expect(of(clara.id)).toHaveProperty('lost')
    await open('third')
    expect((await choices('third')).successors.map((p) => p.id)).toEqual([clara.id])
    for (const photo of [MARINA.photo, CLARA.photo]) expect((await succeed('third', clara.id, { name: 'Julia R News', photo })).statusCode).toBe(409)
    const julia = (await succeed('third', clara.id, { name: 'Julia R News', photo: '/faces/julia.jpg' })).json<Person>()
    expect([await from('By old'), await from('By new'), await from('By third')]).toEqual([id, clara.id, julia.id])
  })
  it('needs a session with the role', async () => {
    const { id } = await lostMarina()
    await open('plain', null, { cwd: join(news(), 'sub') })
    const { successors } = await choices('plain')
    if (successors.length > 0) expect(successors[0]!.obstacle).not.toBeNull()
    expect((await succeed('plain', id)).statusCode).toBe(409)
  })
  it('works in pi, after the user has seen the instructions', async () => {
    const { id } = await lostMarina()
    await openPi('p1')
    const [candidate] = (await choices('p1')).successors
    expect(candidate).toMatchObject({ id, obstacle: null, file: { instructions: 'Do it.' } })
    expect((await succeed('p1', id)).statusCode).toBe(409)
    const clara = (await succeed('p1', id, { print: candidate!.file!.print })).json<Person>()
    expect(clara).toMatchObject({ tool: 'pi', role: 'researcher', tookOver: { from: id } })
    expect(setPiRole).toHaveBeenCalledWith('p1', expect.objectContaining({ name: 'researcher' }))
    expect(of(clara.id)).toMatchObject({ status: 'idle' })
    expect(of(clara.id)).not.toHaveProperty('roleProblem')
  })
  it('takes over from people of the settings file, also in pi’s folder', async () => {
    await openPi('m1', root)
    expect(await from('By m1')).toBe('max')
    await closeAll()
    rmSync(piFile('m1', root))
    await look()
    expect(of('max')).toHaveProperty('lost')
    await openPi('m2', root)
    expect(await from('By m2')).toBeUndefined()
    const leo = (await succeed('m2', 'max', { name: 'Leo W Eversoft', photo: '/faces/leo.jpg' })).json<Person>()
    expect(leo).toMatchObject({ role: 'worker', repo: 'eversoft', tool: 'pi' })
    expect([await from('By m1'), await from('By m2')]).toEqual(['max', leo.id])
  })
  it('keeps the agent that the settings file names, with its limits', async () => {
    writeFileSync(join(root, '.claude/agents/news-research.md'), fx.agentFile('news-research'))
    config = { ...config, people: [...config.people, { id: 'rita', repo: 'ever-news', role: 'researcher', agent: 'news-research', name: 'Rita', photo: '/faces/anna.jpg' }] }
    restart()
    await open('r1', 'news-research')
    await closeAll()
    rmSync(claudeFile('r1'))
    await look()
    expect(of('rita')!.lost!.ways[0]!.steps[0]!.command).toContain('--agent news-research')
    await open('plain', 'researcher')
    expect((await succeed('plain', 'rita')).statusCode).toBe(409)
    await open('r2', 'news-research')
    const clara = (await succeed('r2', 'rita')).json<Person>()
    expect(clara).toMatchObject({ role: 'news-research' })
    expect(of(clara.id)).toMatchObject({ status: 'idle' })
    expect(of(clara.id)).not.toHaveProperty('roleProblem')
  })
  it('asks for the gender only when the photo doesn’t tell', async () => {
    const { id } = await marina()
    const upload = await app.inject({ method: 'PUT', url: `/api/people/${id}/photo`, payload: JPEG, headers: { host: 'localhost:4317', 'content-type': 'image/jpeg' } })
    expect(upload.statusCode).toBe(200)
    rmSync(claudeFile('old'))
    await look()
    await open('new')
    expect((await choices('new')).successors[0]).toMatchObject({ isMan: null })
    expect((await succeed('new', id)).json()).toMatchObject({ message: expect.stringMatching(/man or a woman/) })
    expect((await succeed('new', id, { isMan: true })).statusCode).toBe(400)
    expect((await succeed('new', id, { isMan: false })).statusCode).toBe(201)
  })
  it('can have a new photo of the user, whose gender is then known', async () => {
    const { id } = await lostMarina()
    const upload = await app.inject({ method: 'POST', url: '/api/photos', payload: JPEG, headers: { host: 'localhost:4317', 'content-type': 'image/jpeg' } })
    const { photo } = upload.json<{ photo: string }>()
    expect(photo).toMatch(/^\/photos\/.+\.jpg$/)
    await open('new')
    for (const wrong of ['/photos/nothing.jpg', '/photos/../tower.db', '/etc/passwd']) expect((await succeed('new', id, { photo: wrong })).statusCode).toBe(400)
    const clara = (await succeed('new', id, { photo })).json<Person>()
    expect(clara.photo).toBe(photo)
    await closeAll()
    rmSync(claudeFile('new'))
    await look()
    await open('third')
    expect((await choices('third')).successors[0]).toMatchObject({ isMan: false })
  })
})

describe('the liaison and the notes of a project', () => {
  const inbox = (text: string) => { mkdirSync(join(news(), '.claude/liaison'), { recursive: true }); writeFileSync(join(news(), '.claude/liaison/inbox.md'), text) }
  const note = async (text: string) => (await state()).items.find((i) => i.via === 'note' && i.text.includes(text))
  it('stay apart: earlier notes and messages are the old person’s, later ones the new one’s', async () => {
    const now = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString()
    await open('nl', 'ever-news-liaison', { at: now(-100) })
    await open('al', 'ever-admin-liaison', { cwd: join(root, 'ever-admin') })
    append(claudeFile('al', join(root, 'ever-admin')), fx.sent('ever-news-liaison', 'First question', { sessionId: 'al', cwd: join(root, 'ever-admin'), id: 's1' }))
    inbox('## Needs the working agent\n- 2026-01-02 Look at the logo\n')
    await look()
    await closeAll()
    expect(await note('logo')).toMatchObject({ from: { personId: 'news-liaison' } })
    rmSync(claudeFile('nl'))
    await look()
    await open('nl2', 'ever-news-liaison', { at: now(-30) })
    // Sent to the new session before the user has said who it is. Only that session has this name.
    append(claudeFile('nl2'), fx.agentName('Fresh start', 'nl2'))
    append(claudeFile('al', join(root, 'ever-admin')), fx.sent('Fresh start', 'Hello you', { sessionId: 'al', cwd: join(root, 'ever-admin'), id: 's0', at: now(-20) }))
    await look()
    const mia = (await succeed('nl2', 'news-liaison', { name: 'Mia L News', photo: '/faces/mia.jpg' })).json<Person>()
    expect(mia).toMatchObject({ role: 'liaison' })
    expect((await state()).items.find((i) => i.text === 'Hello you')).toMatchObject({ to: { personId: mia.id } })
    inbox('## Needs the working agent\n- 2026-01-02 Look at the logo\n- Check the font\n')
    await look()
    expect(await note('logo')).toMatchObject({ from: { personId: 'news-liaison' } })
    expect(await note('font')).toMatchObject({ from: { personId: mia.id }, to: { personId: 'news-worker' } })
    expect((await state()).items.find((i) => i.text === 'First question')).toMatchObject({ to: { personId: 'news-liaison' } })
    append(claudeFile('al', join(root, 'ever-admin')), fx.sent('ever-news-liaison', 'Second question', { sessionId: 'al', cwd: join(root, 'ever-admin'), id: 's2', at: new Date(Date.now() + 60_000).toISOString() }))
    await look()
    expect((await state()).items.find((i) => i.text === 'Second question')).toMatchObject({ to: { personId: mia.id } })
  })
})

describe('photos are never used twice', () => {
  it('also not after someone was removed; only the same person comes back with theirs', async () => {
    const { id } = await marina()
    expect((await state()).usedPhotos).toEqual(expect.arrayContaining(['/faces/alex.jpg', MARINA.photo]))
    await call('DELETE', `/api/people/${id}`)
    await open('other', 'researcher')
    expect((await state()).usedPhotos).toContain(MARINA.photo)
    expect((await choices('other')).before).toEqual({ name: MARINA.name, photo: MARINA.photo, isTheirs: false })
    // Another photo is another person, who doesn't get the old messages.
    const clara = (await call('POST', '/api/people', { sessionId: 'other', ...CLARA })).json<Person>()
    expect(clara.id).not.toBe(id)
    expect([await from('By old'), await from('By other')]).toEqual([undefined, clara.id])
    await call('DELETE', `/api/people/${clara.id}`)
    await open('book', null, { cwd: join(root, 'book') })
    expect((await call('POST', '/api/people', { sessionId: 'book', name: 'Emma', role: 'worker', photo: '/faces/hugo.jpg' })).statusCode).toBe(201)
    await open('page', null, { cwd: join(root, 'page') })
    expect((await call('POST', '/api/people', { sessionId: 'page', name: 'Hugo', role: 'worker', photo: '/faces/hugo.jpg' })).statusCode).toBe(409)
  })
  it('the same person comes back in the old session', async () => {
    const { id } = await marina()
    await call('DELETE', `/api/people/${id}`)
    agents = [{ sessionId: 'old', cwd: news(), name: 'old session', pid: 1, status: 'idle' } as { sessionId: string }]
    await look()
    expect((await choices('old')).before).toMatchObject({ photo: MARINA.photo, isTheirs: true })
    expect((await call('POST', '/api/people', { sessionId: 'old', ...MARINA })).json()).toMatchObject({ id })
  })
  it('a name of someone removed stays theirs, and a photo two people had is still their own', async () => {
    const { id } = await marina()
    await call('DELETE', `/api/people/${id}`)
    await open('book', null, { cwd: join(root, 'book') })
    expect((await call('POST', '/api/people', { sessionId: 'book', name: MARINA.name, role: 'worker', photo: '/faces/hugo.jpg' })).statusCode).toBe(409)
    // From before: the same photo was given twice.
    store.saveAdded({ id: 'twin', path: join(root, 'twin'), agent: null, tool: 'claude', repo: 'twin', role: 'researcher', name: 'Twin', photo: MARINA.photo, sessions: [] })
    store.removeAdded('twin')
    await open('twin', null, { cwd: join(root, 'twin') })
    writeFileSync(join(root, '.claude/agents/x.md'), fx.agentFile('x'))
    expect((await call('POST', '/api/people', { sessionId: 'twin', name: 'Twin', role: 'worker', photo: MARINA.photo })).json()).toMatchObject({ message: expect.stringMatching(/man’s photo/) })
    expect(comesBack(store, { sessionId: 'twin', path: join(root, 'twin'), agent: null, tool: 'claude' }, MARINA.photo)).toMatchObject({ id: 'twin' })
  })
  it('knows the photos of a database from before', async () => {
    const { id } = await marina()
    await call('DELETE', `/api/people/${id}`)
    store.close()
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(join(root, 'tower.db'))
    db.exec('DROP TABLE used_photos; DROP TABLE successions; DROP TABLE lost; DROP TABLE genders')
    db.close()
    store = openStore(join(root, 'tower.db'), config)
    start()
    await look()
    expect((await state()).usedPhotos).toEqual(expect.arrayContaining([MARINA.photo, '/faces/max.jpg']))
  })
})
