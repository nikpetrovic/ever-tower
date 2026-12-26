import { DatabaseSync } from 'node:sqlite'
import { appendFileSync, chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createCollector } from '../../src/server/collector.ts'
import type { Config } from '../../src/server/config.ts'
import { openStore } from '../../src/server/store.ts'
import type { Store } from '../../src/server/store.ts'
import type { TowerEvent } from '../../src/shared/types.ts'
import { testConfig } from '../config.ts'
import * as fx from '../fixtures.ts'

let root: string, config: Config, store: Store, agents: () => Promise<string>
const ADMIN = () => join(root, 'ever-admin')
const slug = (path: string) => path.replace(/[^a-zA-Z0-9]/g, '-')
const transcript = (repo: string, session: string) => {
  const dir = join(root, '.claude/projects', slug(join(root, repo)))
  mkdirSync(dir, { recursive: true })
  return join(dir, `${session}.jsonl`)
}
const write = (file: string, ...lines: string[]) => appendFileSync(file, lines.map((l) => l + '\n').join(''))
const send = (id: string, text = 'Hello', cwd = ADMIN()) => fx.sent('ever-news-liaison', text, { id, sessionId: 'aw', cwd })
const inbox = (repo: string, text: string) => {
  mkdirSync(join(root, repo, '.claude/liaison'), { recursive: true })
  writeFileSync(join(root, repo, '.claude/liaison/inbox.md'), text)
}
const make = () => {
  const c = createCollector({ config, store, listAgents: () => agents() })
  const events: TowerEvent[] = []
  c.subscribe((e) => events.push(e))
  const newItems = () => events.splice(0).flatMap((e) => (e.type === 'items' ? e.items.map((i) => i.text) : []))
  return { c, newItems }
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'tower-'))
  config = { ...testConfig, claudeDir: join(root, '.claude'), repos: testConfig.repos.map((r) => ({ ...r, path: join(root, r.name) })) }
  store = openStore(':memory:', config)
  agents = async () => '[]'
})

describe('someone who is asleep', () => {
  const said = (id: string, at: string, name?: string) => write(transcript('ever-admin', id), ...(name ? [fx.agentName(name, id)] : []), fx.closing('Done.', { sessionId: id, cwd: ADMIN(), at, id: `c-${id}` }))
  const asleep = (c: ReturnType<typeof make>['c']) => c.states().find((s) => s.personId === 'admin-worker')?.asleep
  it('has the last session they talked in, which can be woken', async () => {
    said('old', '2026-01-02T10:00:00.000Z', 'Old work')
    said('new', '2026-01-03T10:00:00.000Z', 'Fix login')
    const { c } = make()
    c.tick()
    await c.refreshStates()
    expect(asleep(c)).toEqual({ sessionId: 'new', name: 'Fix login', lastUsed: '2026-01-03T10:00:00.000Z' })
    expect(c.folderOf('new')).toBe(ADMIN())
    expect(c.states().find((s) => s.personId === 'news-worker')?.asleep).toBeUndefined()
  })
  it('has none while a session is open', async () => {
    said('new', '2026-01-03T10:00:00.000Z', 'Fix login')
    agents = async () => JSON.stringify([{ sessionId: 'new', name: 'Fix login', pid: 1, status: 'idle', cwd: ADMIN() }])
    const { c } = make()
    c.tick()
    await c.refreshStates()
    expect(asleep(c)).toBeUndefined()
  })
})

describe('collector', () => {
  it('finds the time of notes that existed on the first run in the transcripts', () => {
    const cwd = join(root, 'ever-news')
    const command = "cat >> .claude/liaison/inbox.md <<'X'\n- 2026-01-02 Pick a colour for the\n  \"new\" button\nX"
    write(transcript('ever-news', 'nw'), fx.toolUse('Bash', { command }, { sessionId: 'nw', cwd, at: '2026-01-02T15:30:00.000Z' }),
      fx.toolUse('Bash', { command: `${command} # again` }, { sessionId: 'nw', cwd, at: '2026-01-02T16:30:00.000Z' }))
    inbox('ever-news', '## Needs the user\n- 2026-01-02 Pick a colour for the\n  "new" button\n- 2026-01-02 Nobody knows when\n')
    const { c } = make()
    c.tick()
    expect(c.items().map((i) => [i.text.slice(11, 17), i.dateOnly, i.dateOnly || i.at])).toEqual([['Nobody', true, true], ['Pick a', false, '2026-01-02T15:30:00.000Z']])
  })
  it('imports existing transcripts and inbox bullets on the first tick', () => {
    write(transcript('ever-admin', 'aw'), send('t1'))
    inbox('ever-news', '## Needs the user\n- 2026-01-02 Pick a colour\n')
    const { c } = make()
    c.tick()
    expect(c.items().map((i) => [i.via, i.dateOnly])).toEqual(expect.arrayContaining([['message', false], ['note', true]]))
  })
  it('emits only the new item when a line is appended', () => {
    const f = transcript('ever-admin', 'aw')
    write(f, send('t1', 'One'))
    const { c, newItems } = make()
    c.tick()
    expect(newItems()).toEqual(['One'])
    write(f, send('t2', 'Two'))
    c.tick()
    expect(newItems()).toEqual(['Two'])
    c.tick()
    expect(newItems()).toEqual([])
  })
  it('emits a changed inbox bullet with the time of the change', () => {
    inbox('ever-news', '## Needs the user\n- 2026-01-02 Pick a colour\n')
    const { c, newItems } = make()
    c.tick(); newItems()
    inbox('ever-news', '')
    c.tick()
    inbox('ever-news', '## Needs the user\n- [done] 2026-01-02 Pick a colour\n')
    c.tick()
    expect(newItems()).toEqual(['[done] 2026-01-02 Pick a colour'])
    const last = c.items().at(-1)!
    expect(last).toMatchObject({ edited: true, dateOnly: false })
    expect(Date.now() - new Date(last.at).getTime()).toBeLessThan(5000)
  })
  it('finds a transcript file created after start, also in a worktree', () => {
    const { c, newItems } = make()
    c.tick()
    write(transcript('ever-admin/.claude/worktrees/w1', 'w'), send('t1', 'From worktree', join(ADMIN(), '.claude/worktrees/w1')))
    c.tick()
    expect(newItems()).toEqual(['From worktree'])
    expect(c.items()[0]!.from).toEqual({ type: 'person', personId: 'admin-worker' })
  })
  it('does not repeat items after a restart with the same database', () => {
    write(transcript('ever-admin', 'aw'), send('t1'))
    make().c.tick()
    const { c } = make()
    c.tick()
    expect(c.items()).toHaveLength(1)
  })
  it('ignores the subagents folder and projects outside the config', () => {
    const sub = join(transcript('ever-admin', 'aw').replace('.jsonl', ''), 'subagents')
    mkdirSync(sub, { recursive: true })
    write(join(sub, 'agent-1.jsonl'), send('t1'))
    write(transcript('other', 'o'), send('t2', 'x', join(root, 'other')))
    const { c } = make()
    c.tick()
    expect(c.items()).toEqual([])
  })
  it('keeps going and warns when one file cannot be read', () => {
    const bad = transcript('ever-admin', 'bad')
    write(bad, send('t0'))
    chmodSync(bad, 0o000)
    write(transcript('ever-admin', 'aw'), send('t1'))
    const { c } = make()
    c.tick()
    expect(c.items()).toHaveLength(1)
    expect(c.warnings()).toEqual([expect.stringContaining('bad.jsonl')])
    chmodSync(bad, 0o600)
    c.tick()
    expect(c.warnings()).toEqual([])
    expect(c.items()).toHaveLength(2)
  })
  it('warns when messages cannot be understood', () => {
    write(transcript('ever-admin', 'aw'), fx.received(undefined, { cwd: ADMIN() }), send('t1'))
    const { c } = make()
    c.tick()
    expect(c.items()).toHaveLength(1)
    expect(c.warnings()).toEqual([expect.stringMatching(/1 .*could not be read/)])
  })
  it('works when nothing exists yet', () => {
    const { c } = make()
    c.tick()
    expect(c.items()).toEqual([])
    expect(c.warnings()).toEqual([expect.stringContaining('projects')])
  })
  it('reports status per person and lists open sessions', async () => {
    write(transcript('ever-admin', 'aw'), send('t1'))
    write(transcript('ever-admin', 'aw2'), fx.userTurn('x', { sessionId: 'aw2', cwd: ADMIN() }))
    agents = async () => JSON.stringify([{ pid: 1, sessionId: 'aw', name: 'One', status: 'idle' }, { pid: 2, sessionId: 'aw2', name: 'Two', status: 'busy' }, { pid: 3, sessionId: 'zz', name: 'Else', status: 'busy' }])
    const { c } = make()
    c.tick()
    await c.refreshStates()
    expect(c.states()).toContainEqual({ personId: 'admin-worker', status: 'working', sessions: ['One', 'Two'], consoles: [{ name: 'One', status: 'idle', attachId: null, sessionId: expect.any(String) }, { name: 'Two', status: 'working', attachId: null, sessionId: expect.any(String) }], restart: expect.stringContaining('claude --resume aw') })
    expect(c.states()).toContainEqual({ personId: 'news-worker', status: 'offline', sessions: [], consoles: [] })
    agents = async () => { throw new Error('timeout') }
    await c.refreshStates()
    expect(c.states()).toContainEqual({ personId: 'admin-worker', status: 'working', sessions: ['One', 'Two'], consoles: [{ name: 'One', status: 'idle', attachId: null, sessionId: expect.any(String) }, { name: 'Two', status: 'working', attachId: null, sessionId: expect.any(String) }], restart: expect.stringContaining('claude --resume aw') })
    expect(c.warnings()).toContainEqual(expect.stringContaining('status'))
  })
  it('survives a locked database and catches up', () => {
    const file = join(root, 'data/tower.db')
    store = openStore(file, config)
    const { c } = make()
    write(transcript('ever-admin', 'aw'), send('t1'))
    const other = new DatabaseSync(file)
    other.exec('BEGIN EXCLUSIVE')
    expect(() => c.tick()).not.toThrow()
    expect(c.warnings().join()).toContain('locked')
    other.exec('ROLLBACK')
    c.tick()
    expect(c.items()).toHaveLength(1)
    expect(c.warnings()).toEqual([])
  })
  it('keeps running when one round fails unexpectedly', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { c } = make()
    c.subscribe(() => { throw new Error('boom') })
    c.start()
    write(transcript('ever-admin', 'aw'), send('t1'))
    await expect.poll(() => c.items().length, { timeout: 2500 }).toBe(1)
    c.stop()
    expect(log).toHaveBeenCalled()
    log.mockRestore()
  })
  it('does not store anything of a neighbouring project with a similar name', () => {
    write(transcript('ever-admin-ui', 'ui'), fx.agentName('private', 'ui'), fx.recap('Private work', { sessionId: 'ui', cwd: join(root, 'ever-admin-ui') }))
    const { c } = make()
    c.tick()
    expect(store.facts()).toMatchObject({ sessions: [], recaps: [] })
  })
  it('warns about a message without a time instead of showing it', () => {
    write(transcript('ever-admin', 'aw'), fx.sent('ever-news-liaison', 'x', { sessionId: 'aw', cwd: ADMIN(), at: '' }), send('t1'))
    const { c } = make()
    c.tick()
    expect(c.items()).toHaveLength(1)
    expect(c.warnings()).toEqual([expect.stringMatching(/1 .*could not be read/)])
  })
  it('does not load the history again for a status check', async () => {
    write(transcript('ever-admin', 'aw'), send('t1'))
    agents = async () => JSON.stringify([{ pid: 1, sessionId: 'aw', name: 'One', status: 'idle' }])
    const { c } = make()
    c.tick()
    const facts = vi.spyOn(store, 'facts')
    await c.refreshStates()
    expect(facts).not.toHaveBeenCalled()
    expect(c.states()).toContainEqual({ personId: 'admin-worker', status: 'idle', sessions: ['One'], consoles: [{ name: 'One', status: 'idle', attachId: null, sessionId: expect.any(String) }] })
  })
  it('runs by itself after start and stops', async () => {
    const f = transcript('ever-admin', 'aw')
    write(f, send('t1'))
    const { c } = make()
    c.start()
    write(f, send('t2', 'Later'))
    await expect.poll(() => c.items().length, { timeout: 2000 }).toBe(2)
    c.stop()
  })
})
