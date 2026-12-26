import { mkdirSync, mkdtempSync, appendFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { createCollector } from '../../src/server/collector.ts'
import type { Config } from '../../src/server/config.ts'
import { HELPER_NAME } from '../../src/server/courier.ts'
import { buildServer } from '../../src/server/http.ts'
import { createOutbox } from '../../src/server/outbox.ts'
import { piFolderName } from '../../src/server/pi.ts'
import type { PiSession } from '../../src/server/piLink.ts'
import { openStore } from '../../src/server/store.ts'
import type { Store } from '../../src/server/store.ts'
import type { Person, TowerEvent, TowerState } from '../../src/shared/types.ts'
import { piConfig } from '../config.ts'
import * as fx from '../fixtures.ts'
import * as pi from '../piFixtures.ts'

const LEO = { name: 'Leo W Tower', role: 'worker', photo: '/faces/leo.jpg' }
const EMMA = { name: 'Emma R Book', role: 'researcher', photo: '/faces/emma.jpg' }
let root: string, config: Config, store: Store, collector: ReturnType<typeof createCollector>, app: ReturnType<typeof buildServer>
let agents: object[], inPi: Pick<PiSession, 'sessionId' | 'cwd' | 'name' | 'busy'>[]

const write = (cwd: string, sessionId: string, ...lines: string[]) => {
  const dir = join(root, '.claude/projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'))
  mkdirSync(dir, { recursive: true })
  appendFileSync(join(dir, `${sessionId}.jsonl`), lines.map((l) => `${l}\n`).join(''))
}
const running = (sessionId: string, cwd: string, o = {}) => ({ sessionId, cwd, name: `${sessionId} session`, pid: 1, status: 'busy', ...o })
const call = (method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) => app.inject({ method, url, payload, headers: { host: 'localhost:4317' } })
const state = async () => (await call('GET', '/api/state')).json<TowerState>()
const look = async () => { collector.tick(); await collector.refreshStates() }
const add = (sessionId: string, person: object) => call('POST', '/api/people', { sessionId, ...person })
const texts = async () => (await state()).items.map((i) => i.text)

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'tower-'))
  config = {
    ...piConfig, claudeDir: join(root, '.claude'), dataDir: join(root, 'data'), repos: piConfig.repos.map((r) => ({ ...r, path: join(root, r.name) })),
    pi: { dir: join(root, '.pi'), linkDir: join(root, 'link'), people: [{ path: root, person: 'max' }] },
  }
  mkdirSync(join(root, '.claude/projects'), { recursive: true })
  mkdirSync(join(root, '.claude/agents'))
  for (const name of ['researcher', 'book-liaison']) writeFileSync(join(root, `.claude/agents/${name}.md`), fx.agentFile(name))
  agents = []
  inPi = []
  store = openStore(join(config.dataDir, 'tower.db'), config)
  collector = createCollector({ config, store, listAgents: async () => JSON.stringify(agents), listPi: async () => inPi.map((s) => pi.open(s.sessionId, s.cwd, s)) })
  app = buildServer({ config, store, collector, outbox: createOutbox({ store, courier: async () => ({ ok: true, msgId: 'm', exact: true }), states: collector.states, onChange: collector.outgoingChanged }) })
})
const tower = () => join(root, 'tower')

describe('agents that are not in EverTower', () => {
  it('are listed while they run, without reading their messages', async () => {
    write(tower(), 't1', fx.userTurn('Hi', { sessionId: 't1', cwd: tower() }), fx.closing('Secret plan', { sessionId: 't1', cwd: tower() }))
    write(join(root, 'ever-news'), 'nw', fx.userTurn('Hi', { sessionId: 'nw', cwd: join(root, 'ever-news') }))
    agents = [running('t1', tower()), running('nw', join(root, 'ever-news')), running('new', join(root, 'ever-admin')), running('closed', tower(), { pid: undefined }),
      running('h', join(root, 'x'), { name: HELPER_NAME })]
    inPi = [{ sessionId: 'p1', cwd: root, name: null, busy: false }, { sessionId: 'p2', cwd: join(root, 'ever-news'), name: null, busy: false }]
    const events: TowerEvent[] = []
    collector.subscribe((e) => events.push(e))
    await look()
    expect((await state()).running).toEqual([
      { sessionId: 't1', name: 't1 session', project: 'tower', path: tower(), status: 'working' },
      { sessionId: 'p2', name: 'pi session', project: 'ever-news', path: join(root, 'ever-news'), status: 'idle', tool: 'pi' },
    ])
    expect(events.filter((e) => e.type === 'running')).toHaveLength(1)
    expect(await texts()).toEqual([])
    expect(store.facts().sessions.map((s) => s.id)).toEqual(['nw'])
    agents = []
    inPi = []
    await look()
    expect((await state()).running).toEqual([])
  })
  it('can be added at once, with their earlier messages', async () => {
    write(tower(), 't1', fx.userTurn('Hi', { sessionId: 't1', cwd: tower() }), fx.closing('Which name?', { sessionId: 't1', cwd: tower() }))
    agents = [running('t1', tower())]
    await look()
    const response = await add('t1', LEO)
    expect(response.statusCode).toBe(201)
    const leo = response.json<Person>()
    expect(leo).toMatchObject({ ...LEO, repo: 'tower', added: true })
    const s = await state()
    expect(s.people.at(-1)).toMatchObject(leo)
    expect(s.running).toEqual([])
    expect(s.states.find((x) => x.personId === leo.id)).toMatchObject({ status: 'working', sessions: ['t1 session'] })
    expect(s.items).toMatchObject([{ text: 'Which name?', from: { type: 'person', personId: leo.id }, forYou: 'open' }])
    expect(s.conversations.find((c) => c.id === 'updates')!.members).toContain(leo.id)
    expect((await call('POST', '/api/messages', { id: '3f1c2a52-6b0e-4a5e-9f43-0d8c5a1b7e11', to: [{ personId: leo.id, session: 't1 session' }], text: 'Leo', urgent: false, answers: null })).statusCode).toBe(202)
  })
  it('stay after a restart, and can be removed and added again without losing anything', async () => {
    write(tower(), 't1', fx.closing('One', { sessionId: 't1', cwd: tower(), id: 'c1' }))
    agents = [running('t1', tower())]
    await look()
    const { id } = (await add('t1', LEO)).json<Person>()
    const again = openStore(join(config.dataDir, 'tower.db'), config)
    expect(again.people().at(-1)).toMatchObject({ id, name: 'Leo W Tower' })
    again.close()

    expect((await call('DELETE', `/api/people/${id}`)).statusCode).toBe(204)
    expect(await state()).toMatchObject({ items: [], running: [{ sessionId: 't1' }], people: { length: 5 } })
    write(tower(), 't1', fx.closing('Two', { sessionId: 't1', cwd: tower(), id: 'c2' }))
    await look()
    expect(await texts()).toEqual([])
    expect((await add('t1', { ...LEO, name: 'Leon W Tower' })).json()).toMatchObject({ id, name: 'Leon W Tower' })
    expect(await texts()).toEqual(['One', 'Two'])
    expect((await call('DELETE', '/api/people/news-worker')).statusCode).toBe(400)
  })
  it('share a project with any roles, each recognised by its agent', async () => {
    const book = join(root, 'book')
    write(book, 'plain', fx.closing('From the plain one', { sessionId: 'plain', cwd: book }))
    write(book, 'res', fx.agentSetting('researcher', 'res'), fx.closing('From research', { sessionId: 'res', cwd: book }))
    agents = [running('plain', book), running('res', book)]
    await look()
    const writer = (await add('plain', { name: 'Tom W Book', role: 'worker', photo: '/faces/tom.jpg' })).json<Person>()
    expect((await state()).running).toMatchObject([{ sessionId: 'res' }])
    const emma = (await add('res', EMMA)).json<Person>()
    expect(emma).toMatchObject({ role: 'researcher', repo: 'book' })
    expect((await state()).items.map((i) => [i.text, i.from])).toEqual(expect.arrayContaining([
      ['From the plain one', { type: 'person', personId: writer.id }], ['From research', { type: 'person', personId: emma.id }]]))
    expect((await state()).running).toEqual([])
  })
  it('don’t bring in other projects below their folder', async () => {
    write(join(root, 'tower/other'), 'o', fx.closing('Not mine', { sessionId: 'o', cwd: join(root, 'tower/other') }))
    write(join(root, 'tower/.claude/worktrees/x'), 'w', fx.closing('Mine', { sessionId: 'w', cwd: join(root, 'tower/.claude/worktrees/x') }))
    write(tower(), 't1', fx.userTurn('Hi', { sessionId: 't1', cwd: tower() }))
    agents = [running('t1', tower()), running('o', join(root, 'tower/other'))]
    await look()
    await add('t1', LEO)
    expect(await texts()).toEqual(['Mine'])
    expect((await state()).running).toMatchObject([{ sessionId: 'o', project: 'other' }])
  })
  it('can work in pi', async () => {
    const news = join(root, 'ever-news')
    const dir = join(root, '.pi/agent/sessions', piFolderName(news))
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, '2026-01-02T10-00-00-000Z_p2.jsonl'), `${pi.header('p2', { cwd: news })}\n${pi.answer('Done in pi.')}\n`)
    inPi = [{ sessionId: 'p2', cwd: news, name: null, busy: true }]
    await look()
    const ben = (await add('p2', { name: 'Ben W News', role: 'worker', photo: '/faces/ben.jpg' })).json<Person>()
    expect(ben).toMatchObject({ tool: 'pi', repo: 'ever-news' })
    expect(await state()).toMatchObject({ items: [{ text: 'Done in pi.', from: { personId: ben.id } }], running: [] })
    expect(collector.states().find((s) => s.personId === ben.id)).toMatchObject({ status: 'working' })
  })
  it('need a name of their own, a role and a matching photo', async () => {
    agents = [running('t1', tower())]
    await look()
    expect((await add('gone', LEO)).statusCode).toBe(404)
    expect((await add('t1', { ...LEO, name: 'nora l news' })).json()).toMatchObject({ message: expect.stringMatching(/already/) })
    expect((await add('t1', { ...LEO, role: ' ' })).statusCode).toBe(400)
    expect((await add('t1', { ...LEO, photo: '/faces/emma.jpg' })).json()).toMatchObject({ message: expect.stringMatching(/man/) })
    expect((await add('t1', { ...LEO, photo: 'https://evil.example/x.jpg' })).statusCode).toBe(400)
    expect((await state()).people).toHaveLength(5)
  })
  it('keep apart from a project with the same folder name', async () => {
    const other = join(root, 'elsewhere/ever-news')
    write(other, 'e', fx.userTurn('Hi', { sessionId: 'e', cwd: other }))
    agents = [running('e', other)]
    await look()
    expect((await add('e', LEO)).json()).toMatchObject({ repo: 'elsewhere/ever-news' })
  })
})

describe('a project with only a liaison', () => {
  it('still shows its notes for the user', async () => {
    const book = join(root, 'book')
    write(book, 'l', fx.agentSetting('book-liaison', 'l'), fx.userTurn('Hi', { sessionId: 'l', cwd: book }))
    mkdirSync(join(book, '.claude/liaison'), { recursive: true })
    writeFileSync(join(book, '.claude/liaison/inbox.md'), '## Needs the user\n- 2026-01-02 Pick a title\n\n## Needs the working agent\n- 2026-01-02 Nobody is there\n')
    agents = [running('l', book)]
    await look()
    const emma = (await add('l', { ...EMMA, role: 'liaison' })).json<Person>()
    expect((await state()).items).toMatchObject([{ via: 'note', from: { personId: emma.id }, to: { type: 'you' }, forYou: 'open' }])
  })
})
