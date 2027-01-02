import { appendFileSync, mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createCollector } from '../../src/server/collector.ts'
import type { Config } from '../../src/server/config.ts'
import { createOutbox } from '../../src/server/outbox.ts'
import { piFolderName } from '../../src/server/pi.ts'
import type { GuardRules, PiSession } from '../../src/server/piLink.ts'
import { openStore } from '../../src/server/store.ts'
import type { Store } from '../../src/server/store.ts'
import { piConfig } from '../config.ts'
import * as pi from '../piFixtures.ts'

const at = (minute: number) => new Date(Date.now() + minute * 60_000).toISOString()
let root: string, config: Config, store: Store
let sessions: (Pick<PiSession, 'sessionId' | 'cwd' | 'name' | 'busy'> & Partial<PiSession>)[]
const setPiGuard = vi.fn(async (sessionId: string, rules: GuardRules) => { sessions = sessions.map((s) => (s.sessionId === sessionId ? { ...s, guard: { version: 1, safeGuard: true, ...s.guard, rules } } : s)); return true })
const file = (id: string, folder = root) => {
  const dir = join(root, '.pi/agent/sessions', piFolderName(folder))
  mkdirSync(dir, { recursive: true })
  return join(dir, `2026-01-02T10-00-00-000Z_${id}.jsonl`)
}
const write = (f: string, ...lines: string[]) => appendFileSync(f, lines.map((l) => `${l}\n`).join(''))
const make = () => {
  const c = createCollector({ config, store, listAgents: async () => '[]', listPi: async () => sessions.map((s) => pi.open(s.sessionId, s.cwd, s)), setPiGuard })
  const send = vi.fn(async (_session: string, m: { id: string; text: string }) => ({ ok: true as const, msgId: m.id, exact: true }))
  const outbox = createOutbox({ store, courier: vi.fn(), pi: { send }, states: c.states, onChange: c.outgoingChanged })
  return { c, send, outbox }
}
const max = (c: ReturnType<typeof createCollector>) => c.states().find((s) => s.personId === 'max')

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'tower-'))
  config = { ...piConfig, claudeDir: join(root, '.claude'), repos: piConfig.repos.map((r) => ({ ...r, path: join(root, r.name) })), pi: { dir: join(root, '.pi'), linkDir: join(root, 'link'), people: [{ path: root, person: 'max' }] } }
  mkdirSync(join(root, '.claude/projects'), { recursive: true })
  store = openStore(':memory:', config)
  sessions = []
})

describe('the safety check in pi', () => {
  const session = (o: Partial<PiSession> = {}) => ({ sessionId: 'p1', cwd: root, name: 'Logo', busy: false, ...o })
  const send = (outbox: ReturnType<typeof make>['outbox']) => outbox.send({ id: 'a', to: [{ personId: 'max', session: 'Logo' }], text: 'Go', urgent: false, answers: null })
  it('tells the session every project once, and is passed then', async () => {
    setPiGuard.mockClear()
    sessions = [session({ guard: { version: 1, rules: null, safeGuard: false } })]
    const { c } = make()
    await c.refreshStates()
    await c.refreshStates()
    expect(setPiGuard).toHaveBeenCalledExactlyOnceWith('p1', { projects: config.repos.map((r) => r.path), own: config.repos.filter((r) => r.name === 'eversoft').map((r) => r.path) })
    expect(max(c)).toMatchObject({ guarded: { safeGuard: false } })
    expect(max(c)!.roleProblem).toBeUndefined()
  })
  it('sends nothing to a session with an older add-on', async () => {
    sessions = [session({ guard: undefined })]
    const { c, outbox, send: pass } = make()
    await c.refreshStates()
    expect(max(c)!.roleProblem!.reason).toContain('safety check')
    expect(max(c)!.guarded).toBeUndefined()
    expect(() => send(outbox)).toThrow('safety check')
    expect(pass).not.toHaveBeenCalled()
  })
  it('isn’t passed until the add-on knows the projects', async () => {
    setPiGuard.mockResolvedValueOnce(false)
    sessions = [session({ guard: { version: 1, rules: null, safeGuard: true } })]
    const { c } = make()
    await c.refreshStates()
    expect(max(c)!.roleProblem!.reason).toContain('doesn’t know your projects yet')
  })
})

describe('people who work in pi', () => {
  it('leave their closing replies, only from their own folder', () => {
    write(file('p1'), pi.header('p1', { cwd: root }), pi.answer('Logo is done.'))
    write(file('p2', join(root, 'ever-news')), pi.header('p2', { cwd: join(root, 'ever-news') }), pi.answer('Elsewhere'))
    const { c } = make()
    c.tick()
    expect(c.items()).toMatchObject([{ kind: 'closing', text: 'Logo is done.', sessionId: 'p1', from: { type: 'person', personId: 'max' } }])
    write(file('p1'), pi.answer('More.'))
    c.tick()
    expect(c.items().map((i) => i.text)).toEqual(['Logo is done.', 'More.'])
    expect(c.warnings()).toEqual([])
  })
  it('have a status, and a session name that never repeats', async () => {
    const { c } = make()
    await c.refreshStates()
    expect(max(c)).toMatchObject({ status: 'offline', sessions: [] })
    sessions = [{ sessionId: 'aaaa1111', cwd: root, name: null, busy: false }, { sessionId: 'bbbb2222', cwd: root, name: null, busy: true }, { sessionId: 'c', cwd: join(root, 'ever-news'), name: 'Not mine', busy: true }]
    await c.refreshStates()
    expect(max(c)).toMatchObject({ status: 'working', sessions: ['eversoft worker (1111)', 'eversoft worker (2222)'] })
    sessions = [{ sessionId: 'aaaa1111', cwd: root, name: null, busy: false }]
    await c.refreshStates()
    expect(max(c)).toMatchObject({ status: 'idle', sessions: ['eversoft worker'], consoles: [{ sessionId: 'aaaa1111', attachId: null }] })
  })
  it('get messages straight from EverTower, and "read" follows from their file', async () => {
    const { c, send, outbox } = make()
    write(file('p1'), pi.header('p1', { cwd: root }), pi.answer('Shall I merge it?', { at: at(-1) }))
    sessions = [{ sessionId: 'p1', cwd: root, name: 'Logo', busy: false }]
    c.tick()
    await c.refreshStates()
    const [question] = c.items()
    expect(question).toMatchObject({ forYou: 'open' })
    await outbox.send({ id: 'a', to: [{ personId: 'max', session: 'Logo' }], text: 'Yes', urgent: true, answers: question!.id })
    expect(send).toHaveBeenCalledWith('p1', { id: 'a:max', text: 'URGENT\nYes', urgent: true })
    const reply = () => c.items().find((i) => i.via === 'reply')?.outgoing?.state
    expect(reply()).toBe('sent')
    write(file('p1'), pi.prompt('URGENT\nYes', at(20)))
    c.tick()
    expect(reply()).toBe('read')
    // pi takes it as typed by the user, so it approves too.
    expect(c.items().find((i) => i.id === question!.id)).toMatchObject({ forYou: 'done' })
    expect(c.items()).toHaveLength(2)
  })
  it('keep their question open after a message to everyone', async () => {
    const { c, outbox, send } = make()
    write(file('p1'), pi.header('p1', { cwd: root }), pi.answer('Which colour?', { at: at(-1) }))
    sessions = [{ sessionId: 'p1', cwd: root, name: 'Logo', busy: false }]
    c.tick()
    await c.refreshStates()
    await outbox.send({ id: 'a', to: [{ personId: 'max', session: 'Logo' }], text: 'Lunch', urgent: false, answers: null, audience: 'affected' })
    write(file('p1'), pi.prompt(send.mock.calls[0]![1].text, at(1)))
    c.tick()
    expect(c.items().map((i) => i.outgoing?.state ?? i.forYou)).toEqual(['open', 'read'])
  })
  it('read two equal messages one after the other', async () => {
    const { c, outbox, send } = make()
    write(file('p1'), pi.header('p1', { cwd: root }))
    sessions = [{ sessionId: 'p1', cwd: root, name: 'Logo', busy: false }]
    c.tick()
    await c.refreshStates()
    for (const id of ['a', 'b']) await outbox.send({ id, to: [{ personId: 'max', session: 'Logo' }], text: 'Yes', urgent: false, answers: null })
    write(file('p1'), pi.prompt(send.mock.calls[0]![1].text, at(1)))
    c.tick()
    const states = () => c.items().map((i) => i.outgoing?.state)
    expect(states()).toEqual(['read', 'sent'])
    write(file('p1'), pi.prompt(send.mock.calls[1]![1].text, at(2)))
    c.tick()
    expect(states()).toEqual(['read', 'read'])
  })
})
