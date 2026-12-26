import { appendFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createCollector } from '../../src/server/collector.ts'
import type { Config } from '../../src/server/config.ts'
import { buildServer } from '../../src/server/http.ts'
import { createOutbox } from '../../src/server/outbox.ts'
import { piFolderName } from '../../src/server/pi.ts'
import type { PiRole, PiSession } from '../../src/server/piLink.ts'
import { openStore } from '../../src/server/store.ts'
import type { Store } from '../../src/server/store.ts'
import type { Person, SessionChoices, TowerState } from '../../src/shared/types.ts'
import { piConfig } from '../config.ts'
import * as fx from '../fixtures.ts'
import * as pi from '../piFixtures.ts'

const MARINA = { name: 'Marina R News', role: 'researcher', photo: '/faces/emma.jpg' }
let root: string, config: Config, store: Store, collector: ReturnType<typeof createCollector>, app: ReturnType<typeof buildServer>
let agents: { sessionId: string }[], inPi: PiSession[]
const setPiRole = vi.fn(async (sessionId: string, role: PiRole | null) => {
  inPi = inPi.map((s) => (s.sessionId === sessionId ? { ...s, role: role && { name: role.name, print: role.print } } : s))
  return true
})
const send = vi.fn(async (_session: string, m: { id: string }) => ({ ok: true as const, msgId: m.id, exact: true }))
const courier = vi.fn(async () => ({ ok: true as const, msgId: 'c', exact: true }))
const wake = vi.fn(async () => ({ ok: true as const, name: 'cl session' }))

const news = () => join(root, 'ever-news')
const call = (method: 'GET' | 'POST' | 'DELETE' | 'PATCH', url: string, payload?: object) => app.inject({ method, url, payload, headers: { host: 'localhost:4317' } })
const state = async () => (await call('GET', '/api/state')).json<TowerState>()
const look = async () => { collector.tick(); await collector.refreshStates() }
const choices = async (id: string) => (await call('GET', `/api/sessions/${id}`)).json<SessionChoices>()
const candidate = async (session: string, person: string) => (await choices(session)).returning.find((p) => p.id === person)
const of = (id: string) => collector.states().find((s) => s.personId === id)!
const from = async (text: string) => { const f = (await state()).items.find((i) => i.text === text)?.from; return f?.type === 'person' ? f.personId : f?.type }
const move = async (person: string, sessionId: string) => call('POST', `/api/people/${person}/sessions`, { sessionId, print: (await candidate(sessionId, person))?.file?.print })
const write = (to: string, session: string) => call('POST', '/api/messages', { id: crypto.randomUUID(), to: [{ personId: to, session }], text: 'Go on', urgent: false, answers: null })
const inClaude = (sessionId: string, cwd: string, ...lines: string[]) => {
  const dir = join(root, '.claude/projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'))
  mkdirSync(dir, { recursive: true })
  appendFileSync(join(dir, `${sessionId}.jsonl`), lines.map((l) => `${l}\n`).join(''))
  if (!agents.some((a) => a.sessionId === sessionId)) agents = [...agents, { sessionId, cwd, name: `${sessionId} session`, pid: 1, status: 'idle' } as { sessionId: string }]
}
const inPiFile = (sessionId: string, cwd: string, ...lines: string[]) => {
  const dir = join(root, '.pi/agent/sessions', piFolderName(cwd))
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `2026-01-02T10-00-00-000Z_${sessionId}.jsonl`)
  appendFileSync(file, [...(existsSync(file) ? [] : [pi.header(sessionId, { cwd })]), ...lines].map((l) => `${l}\n`).join(''))
}
const roleFile = (tools = 'Read, Grep') => writeFileSync(join(root, '.claude/agents/researcher.md'), `---\nname: researcher\ntools: ${tools}\n---\nFind it.\n`)
const start = () => {
  collector = createCollector({ config, store, listAgents: async () => JSON.stringify(agents), listPi: async () => inPi, setPiRole })
  app = buildServer({ config, store, collector, outbox: createOutbox({ store, courier, pi: { send }, wake, states: collector.states, onChange: collector.outgoingChanged }) })
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'tower-'))
  config = {
    ...piConfig, claudeDir: join(root, '.claude'), dataDir: join(root, 'data'), repos: piConfig.repos.map((r) => ({ ...r, path: join(root, r.name) })),
    pi: { dir: join(root, '.pi'), linkDir: join(root, 'link'), people: [{ path: root, person: 'max' }] },
  }
  mkdirSync(join(root, '.claude/projects'), { recursive: true })
  mkdirSync(join(root, '.claude/agents'))
  roleFile()
  agents = []
  inPi = []
  for (const f of [setPiRole, send, courier, wake]) f.mockClear()
  store = openStore(join(root, 'tower.db'), config)
  start()
})

/** Marina in Claude Code, whose session is then closed. */
const marinaInClaude = async () => {
  inClaude('cl', news(), fx.agentSetting('researcher', 'cl'), fx.closing('From Claude', { sessionId: 'cl', cwd: news(), id: 'c1' }))
  await look()
  const marina = (await call('POST', '/api/people', { sessionId: 'cl', ...MARINA })).json<Person>()
  agents = []
  await look()
  return marina
}
const openPi = async (id = 'p1', cwd = news(), o: Partial<PiSession> = {}) => { inPi = [...inPi, pi.open(id, cwd, { name: 'In pi', ...o })]; await look() }

describe('from Claude Code to pi', () => {
  it('someone stays the same person, with all messages, and really has the role', async () => {
    const marina = await marinaInClaude()
    await openPi()
    expect(await candidate('p1', marina.id)).toMatchObject({ name: MARINA.name, role: 'researcher', obstacle: null, movesFrom: 'claude', file: { tools: ['Read', 'Grep'], instructions: 'Find it.' } })
    expect((await move(marina.id, 'p1')).statusCode).toBe(204)
    inPiFile('p1', news(), pi.answer('From pi'))
    await look()
    const now = await state()
    expect(now.people.filter((p) => p.name === MARINA.name)).toEqual([expect.objectContaining({ id: marina.id, tool: 'pi', role: 'researcher', photo: MARINA.photo })])
    expect([await from('From Claude'), await from('From pi')]).toEqual([marina.id, marina.id])
    expect(setPiRole).toHaveBeenCalledWith('p1', expect.objectContaining({ name: 'researcher', tools: ['read', 'grep'] }))
    expect(of(marina.id)).toMatchObject({ status: 'idle', restart: `cd '${news()}' && pi --session p1`, elsewhere: [{ tool: 'claude', restart: `cd '${news()}' && claude --resume cl` }] })
    expect(of(marina.id)).not.toHaveProperty('roleProblem')
    expect(now.running).toEqual([])
    expect((await write(marina.id, 'In pi')).statusCode).toBe(202)
    await vi.waitFor(() => expect(send).toHaveBeenCalledWith('p1', expect.anything()))
    expect(courier).not.toHaveBeenCalled()
  })
  it('stays after EverTower starts again', async () => {
    const marina = await marinaInClaude()
    await openPi()
    await move(marina.id, 'p1')
    store.close()
    store = openStore(join(root, 'tower.db'), config)
    start()
    await look()
    expect(of(marina.id)).toMatchObject({ status: 'idle' })
    expect(await from('From Claude')).toBe(marina.id)
  })
  it('a new Claude session with the same agent is nobody’s, but her old one is still hers', async () => {
    const marina = await marinaInClaude()
    await openPi()
    await move(marina.id, 'p1')
    inClaude('cl2', news(), fx.agentSetting('researcher', 'cl2'), fx.closing('Who am I', { sessionId: 'cl2', cwd: news(), id: 'c2' }))
    await look()
    expect((await state()).running).toMatchObject([{ sessionId: 'cl2' }])
    expect(await from('Who am I')).toBeUndefined()
    agents = []
    inPi = []
    inClaude('cl', news(), fx.closing('Old one again', { sessionId: 'cl', cwd: news(), id: 'c3' }))
    await look()
    expect(await from('Old one again')).toBe(marina.id)
    expect(of(marina.id)).toMatchObject({ status: 'idle', sessions: ['cl session'] })
    expect((await write(marina.id, 'cl session')).statusCode).toBe(202)
    await vi.waitFor(() => expect(courier).toHaveBeenCalled())
    // She works in pi now, so a message never wakes the old session.
    agents = []
    await look()
    expect(of(marina.id)).not.toHaveProperty('asleep')
  })
  it('the command for her old session never brings her back without her role', async () => {
    const marina = await marinaInClaude()
    await openPi()
    await move(marina.id, 'p1')
    expect(of(marina.id).elsewhere).toEqual([{ tool: 'claude', restart: `cd '${news()}' && claude --resume cl` }])
    writeFileSync(join(root, '.claude/agents/writer.md'), fx.agentFile('writer'))
    store.setRoleOf(marina.id, 'writer')
    collector.peopleChanged()
    await look()
    expect(of(marina.id).elsewhere).toEqual([{ tool: 'claude', restart: expect.stringMatching(/claude --resume cl --agent '?writer'?$/) }])
    // Without the file, Claude Code would open it without any limits.
    store.setRoleOf(marina.id, 'researcher')
    rmSync(join(root, '.claude/agents/researcher.md'))
    collector.peopleChanged()
    await look()
    expect(of(marina.id).elsewhere).toEqual([{ tool: 'claude', problem: expect.stringMatching(/researcher/) }])
  })
  it('isn’t possible while a session of hers is open, or without what the role needs', async () => {
    const marina = await marinaInClaude()
    inClaude('cl', news())
    await openPi()
    expect((await candidate('p1', marina.id))!.obstacle!.reason).toMatch(/“cl session”.*open/)
    expect((await move(marina.id, 'p1')).statusCode).toBe(409)
    agents = []
    roleFile('Read, WebSearch')
    inPi = [pi.open('p1', news(), { tools: ['read'] })]
    await look()
    expect((await candidate('p1', marina.id))!.obstacle!.reason).toMatch(/WebSearch/)
    inPi = [pi.open('p1', news(), { takesRoles: false })]
    await look()
    expect((await candidate('p1', marina.id))!.obstacle!.reason).toMatch(/too old/)
    expect((await move(marina.id, 'p1')).statusCode).toBe(409)
    expect(of(marina.id).status).toBe('offline')
  })
  it('needs the instructions to be the ones the user has seen', async () => {
    const marina = await marinaInClaude()
    await openPi()
    const { print } = (await candidate('p1', marina.id))!.file!
    roleFile('Read, Bash')
    for (const p of [print, undefined]) expect((await call('POST', `/api/people/${marina.id}/sessions`, { sessionId: 'p1', print: p })).json()).toMatchObject({ message: expect.stringMatching(/has changed/) })
    expect(setPiRole).not.toHaveBeenCalled()
  })
  it('works for people of the settings file too, only in their own project', async () => {
    inClaude('nw', news(), fx.closing('Built it', { sessionId: 'nw', cwd: news(), id: 'n1' }))
    await look()
    agents = []
    await openPi('p1', news())
    await openPi('p2', join(root, 'ever-admin'))
    expect(await candidate('p2', 'news-worker')).toBeUndefined()
    expect((await move('news-worker', 'p1')).statusCode).toBe(204)
    expect(of('news-worker')).toMatchObject({ status: 'idle' })
    expect(await from('Built it')).toBe('news-worker')
    // Notes of the liaison still go to the worker of the project.
    mkdirSync(join(news(), '.claude/liaison'), { recursive: true })
    writeFileSync(join(news(), '.claude/liaison/inbox.md'), '## Needs the working agent\n- 2026-01-02 Look at the logo\n')
    await look()
    expect((await state()).items.find((i) => i.via === 'note')).toMatchObject({ to: { type: 'person', personId: 'news-worker' } })
  })
  it.each([['researcher', '/faces/emma.jpg', '/faces/clara.jpg'], ['worker', '/faces/ben.jpg', '/faces/tom.jpg']])('someone new in Claude Code doesn’t take the place of the %s who moved', async (role, photo, other) => {
    const setting = (id: string) => (role === 'worker' ? [] : [fx.agentSetting(role, id)])
    const cwd = join(root, 'other')
    mkdirSync(cwd)
    inClaude('cl', cwd, ...setting('cl'), fx.closing('From Claude', { sessionId: 'cl', cwd, id: 'c1' }))
    await look()
    const first = (await call('POST', '/api/people', { sessionId: 'cl', name: 'First', role, photo })).json<Person>()
    agents = []
    await openPi('p1', cwd)
    expect((await move(first.id, 'p1')).statusCode).toBe(204)
    inClaude('cl2', cwd, ...setting('cl2'), fx.closing('I am new', { sessionId: 'cl2', cwd, id: 'c2' }))
    await look()
    const added = await call('POST', '/api/people', { sessionId: 'cl2', name: 'Second', role, photo: other })
    expect(added.statusCode).toBe(201)
    const second = added.json<Person>()
    expect(second.id).not.toBe(first.id)
    await look()
    expect((await state()).people.find((p) => p.id === first.id)).toMatchObject({ name: 'First', tool: 'pi' })
    expect([await from('From Claude'), await from('I am new')]).toEqual([first.id, second.id])
  })
  describe('and back, while someone else has the same agent by now', () => {
    let first: Person, second: Person
    const open = async (id: string) => {
      inClaude(id, news(), fx.agentSetting('researcher', id), fx.closing(`By ${id}`, { sessionId: id, cwd: news(), id: `c-${id}` }))
      await look()
    }
    beforeEach(async () => {
      first = await marinaInClaude()
      await openPi()
      await move(first.id, 'p1')
      await open('s1')
      second = (await call('POST', '/api/people', { sessionId: 's1', name: 'Second', role: 'researcher', photo: '/faces/clara.jpg' })).json<Person>()
      inPi = []
      agents = []
      await open('s2')
      expect(await from('By s2')).toBe(second.id)
      // Hers, so she can go on in it.
      agents = []
      inClaude('cl', news())
      await look()
      expect(of(first.id).status).toBe('idle')
      agents = []
      await look()
    })
    const moveBack = async () => {
      // Someone new started it, and the user says that it is her.
      await call('DELETE', `/api/people/${second.id}`)
      await open('f1')
      expect((await move(first.id, 'f1')).statusCode).toBe(204)
    }
    it('sessions of a removed person don’t go to the other one', async () => {
      await moveBack()
      await look()
      expect([await from('By f1'), await from('From Claude')]).toEqual([first.id, first.id])
      expect((await state()).items.filter((i) => ['By s1', 'By s2'].includes(i.text) && i.from.type === 'person' && i.from.personId === first.id)).toEqual([])
    })
    it('everyone keeps their sessions, and a new one is nobody’s until the user says who it is', async () => {
      await moveBack()
      // The second one comes back too, in their own session.
      agents = []
      await open('s1')
      expect((await state()).running).toMatchObject([{ sessionId: 's1' }])
      const back = await call('POST', '/api/people', { sessionId: 's1', name: 'Second', role: 'researcher', photo: '/faces/clara.jpg' })
      expect(back.json()).toMatchObject({ id: second.id })
      await look()
      expect([await from('By f1'), await from('From Claude'), await from('By s1')]).toEqual([first.id, first.id, second.id])
      agents = []
      await open('x1')
      expect((await state()).running).toMatchObject([{ sessionId: 'x1' }])
      expect((await move(first.id, 'x1')).statusCode).toBe(204)
      expect(await from('By x1')).toBe(first.id)
      expect(of(first.id).status).toBe('idle')
      agents = []
      await open('x2')
      const third = await call('POST', '/api/people', { sessionId: 'x2', name: 'Third', role: 'researcher', photo: '/faces/julia.jpg' })
      expect(third.statusCode).toBe(201)
      await look()
      expect(await from('By x2')).toBe(third.json<Person>().id)
      expect([first.id, second.id]).not.toContain(third.json<Person>().id)
    })
  })
  it('comes back as the same person after being removed', async () => {
    const marina = await marinaInClaude()
    await openPi()
    await move(marina.id, 'p1')
    await call('DELETE', `/api/people/${marina.id}`)
    await look()
    expect((await state()).running).toMatchObject([{ sessionId: 'p1' }])
    const { file } = (await choices('p1')).roles.find((r) => r.name === 'researcher')!
    expect((await call('POST', '/api/people', { sessionId: 'p1', print: file!.print, ...MARINA })).json()).toMatchObject({ id: marina.id, tool: 'pi' })
    expect(await from('From Claude')).toBe(marina.id)
  })
})

describe('from pi to Claude Code', () => {
  const marinaInPi = async () => {
    inPiFile('p1', news(), pi.answer('From pi'))
    await openPi()
    const { file } = (await choices('p1')).roles.find((r) => r.name === 'researcher')!
    const marina = (await call('POST', '/api/people', { sessionId: 'p1', print: file!.print, ...MARINA })).json<Person>()
    inPi = []
    await look()
    return marina
  }
  it('keeps the messages, and can be woken from then on', async () => {
    const marina = await marinaInPi()
    inClaude('cl', news(), fx.agentSetting('researcher', 'cl'), fx.closing('From Claude', { sessionId: 'cl', cwd: news(), id: 'c1' }))
    await look()
    expect(await candidate('cl', marina.id)).toMatchObject({ movesFrom: 'pi', role: 'researcher', obstacle: null })
    expect((await move(marina.id, 'cl')).statusCode).toBe(204)
    expect((await state()).people.find((p) => p.id === marina.id)).not.toHaveProperty('tool')
    expect([await from('From Claude'), await from('From pi')]).toEqual([marina.id, marina.id])
    expect(of(marina.id)).toMatchObject({ status: 'idle', restart: `cd '${news()}' && claude --resume cl`, elsewhere: [{ tool: 'pi', restart: `cd '${news()}' && pi --session p1` }] })
    agents = []
    await look()
    expect(of(marina.id)).toMatchObject({ asleep: { sessionId: 'cl' } })
    expect(of(marina.id)).not.toHaveProperty('roleProblem')
    // Her old pi session is still read when it is opened again.
    inPiFile('p1', news(), pi.answer('More from pi'))
    await openPi('p1')
    expect(await from('More from pi')).toBe(marina.id)
  })
  it('needs a session that was started with the role', async () => {
    const marina = await marinaInPi()
    writeFileSync(join(root, '.claude/agents/writer.md'), fx.agentFile('writer'))
    inClaude('w', news(), fx.agentSetting('writer', 'w'), fx.closing('Hi', { sessionId: 'w', cwd: news() }))
    await look()
    const { role, obstacle } = (await candidate('w', marina.id))!
    expect(role).toBe('researcher')
    expect(obstacle!.ways[0]!.steps.at(-1)!.command).toContain('--agent researcher')
    expect((await move(marina.id, 'w')).statusCode).toBe(409)
  })
  it('works for a folder that isn’t a project yet, and frees it in pi', async () => {
    inPiFile('m1', root, pi.answer('Logo done'))
    await openPi('m1', root)
    inPi = []
    inClaude('mc', root, fx.closing('In Claude now', { sessionId: 'mc', cwd: root, id: 'm9' }))
    await look()
    expect((await move('max', 'mc')).statusCode).toBe(204)
    expect(of('max')).toMatchObject({ status: 'idle', sessions: ['mc session'] })
    expect([await from('Logo done'), await from('In Claude now')]).toEqual(['max', 'max'])
    await openPi('m2', root)
    expect((await state()).running).toMatchObject([{ sessionId: 'm2' }])
  })
  it('someone from the settings file with a role leaves the project’s worker alone', async () => {
    config = { ...config, people: [...config.people, { id: 'rita', repo: 'ever-news', role: 'researcher', name: 'Rita', photo: MARINA.photo, tool: 'pi' }], pi: { ...config.pi!, people: [...config.pi!.people, { path: news(), person: 'rita' }] } }
    store.close()
    store = openStore(join(root, 'tower.db'), config)
    start()
    inClaude('nw', news(), fx.closing('Built it', { sessionId: 'nw', cwd: news(), id: 'n1' }))
    await look()
    agents = []
    inClaude('rc', news(), fx.agentSetting('researcher', 'rc'), fx.closing('Found it', { sessionId: 'rc', cwd: news(), id: 'r1' }))
    await look()
    expect((await move('rita', 'rc')).statusCode).toBe(204)
    await look()
    expect([await from('Built it'), await from('Found it')]).toEqual(['news-worker', 'rita'])
  })
  it('and back to pi again', async () => {
    const marina = await marinaInPi()
    inClaude('cl', news(), fx.agentSetting('researcher', 'cl'), fx.closing('From Claude', { sessionId: 'cl', cwd: news(), id: 'c1' }))
    await look()
    await move(marina.id, 'cl')
    agents = []
    await openPi('p2')
    // The instructions were approved the first time.
    expect(await candidate('p2', marina.id)).not.toHaveProperty('file')
    expect((await move(marina.id, 'p2')).statusCode).toBe(204)
    expect(of(marina.id)).toMatchObject({ status: 'idle' })
    expect(of(marina.id)).not.toHaveProperty('roleProblem')
    expect(await from('From Claude')).toBe(marina.id)
  })
})

it('a database from before keeps its sessions in pi', async () => {
  inPiFile('p1', news(), pi.answer('From pi'))
  store.close()
  const file = join(root, 'old.db')
  const db = new DatabaseSync(file)
  db.exec(`CREATE TABLE added (id TEXT PRIMARY KEY, path TEXT, agent TEXT, tool TEXT, repo TEXT, role TEXT, name TEXT, photo TEXT, removed INTEGER);
    CREATE TABLE added_sessions (session TEXT PRIMARY KEY, person TEXT)`)
  db.prepare('INSERT INTO added VALUES (?, ?, NULL, ?, ?, ?, ?, ?, 0)').run('old', news(), 'pi', 'ever-news', 'worker', 'Ben W News', '/faces/ben.jpg')
  db.prepare('INSERT INTO added_sessions VALUES (?, ?)').run('p1', 'old')
  db.close()
  store = openStore(file, config)
  start()
  await openPi()
  expect(await from('From pi')).toBe('old')
  expect(of('old')).toMatchObject({ status: 'idle' })
})
