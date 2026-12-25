import { beforeEach, describe, expect, it } from 'vitest'
import { createJoiner } from '../../src/server/join.ts'
import { openStore } from '../../src/server/store.ts'
import type { Store } from '../../src/server/store.ts'
import { parseLine } from '../../src/server/transcript.ts'
import type { Party } from '../../src/shared/types.ts'
import { testConfig } from '../config.ts'
import * as fx from '../fixtures.ts'

const person = (personId: string): Party => ({ type: 'person', personId })
const ADMIN = '/x/ever-admin', NEWS = '/x/ever-news'
const at = (minutes: number) => new Date(Date.UTC(2026, 0, 2, 10, minutes)).toISOString()
let store: Store
let joiner: ReturnType<typeof createJoiner>
const feed = (...lines: string[]) => lines.flatMap((l) => parseLine(l).events).forEach((e) => joiner.apply(e))
const items = () => { joiner.flush(); return joiner.items() }

// aw/nw: the two workers; al/nl: the two liaisons
const start = () => feed(
  fx.userTurn('x', { sessionId: 'aw', cwd: ADMIN }), fx.agentName('Fix login', 'aw'),
  fx.agentSetting('ever-admin-liaison', 'al'), fx.userTurn('x', { sessionId: 'al', cwd: ADMIN }),
  fx.userTurn('x', { sessionId: 'nw', cwd: NEWS }), fx.agentName('Build widgets', 'nw'),
  fx.agentSetting('ever-news-liaison', 'nl'), fx.userTurn('x', { sessionId: 'nl', cwd: NEWS }))
const send = (o: { id: string; from: string; to: string; text?: string; min?: number; cwd?: string }) =>
  fx.sent(o.to, o.text ?? 'Hello', { id: o.id, sessionId: o.from, cwd: o.cwd ?? ADMIN, at: at(o.min ?? 0), summary: 'Short' })
const receive = (o: { by: string; msgId?: string; text?: string; min?: number; name?: string; from?: string; cwd?: string }) =>
  fx.received(o.text ?? 'Hello', { sessionId: o.by, cwd: o.cwd ?? NEWS, msgId: o.msgId, at: at(o.min ?? 0), name: o.name ?? 'ever-admin-liaison', from: o.from })

beforeEach(() => { store = openStore(':memory:', testConfig); joiner = createJoiner(store); start() })

describe('messages', () => {
  const s = send({ id: 't1', from: 'al', to: 'ever-news-liaison' })
  const ok = fx.sentOk('t1', 'm1', { sessionId: 'al' })
  const r = receive({ by: 'nl', msgId: 'm1', min: 1 })
  for (const [name, order] of [['sent first', [s, ok, r]], ['received first', [r, s, ok]]] as const) {
    it(`shows a message once when both copies are read, ${name}`, () => {
      for (const line of order) { feed(line); joiner.flush() }
      expect(joiner.items()).toEqual([{
        id: 't1', kind: 'cross', via: 'message', at: at(0), dateOnly: false, from: person('admin-liaison'), to: person('news-liaison'),
        text: 'Hello', summary: 'Short', delivery: 'confirmed', edited: false, forYou: null, outgoing: null }])
    })
  }
  it('reports what changed and what was replaced', () => {
    feed(r)
    expect(joiner.flush().changed).toHaveLength(1)
    feed(s, ok)
    const f = joiner.flush()
    expect(f.changed.map((i) => i.id)).toEqual(['t1'])
    expect(f.removed).toEqual(['m1'])
    expect(joiner.flush()).toEqual({ changed: [], removed: [] })
  })
  it('joins without msg_id when text and recipient match', () => {
    feed(send({ id: 't1', from: 'al', to: 'ever-news-liaison' }), receive({ by: 'nl', min: 2 }))
    expect(items()).toHaveLength(1)
  })
  it('keeps two identical texts sent an hour apart as two items', () => {
    feed(send({ id: 't1', from: 'al', to: 'ever-news-liaison' }), receive({ by: 'nl' }),
      send({ id: 't2', from: 'al', to: 'ever-news-liaison', min: 60 }), receive({ by: 'nl', min: 60 }))
    expect(items().map((i) => i.delivery)).toEqual(['confirmed', 'confirmed'])
  })
  it('keeps the same text sent to two people as two items', () => {
    feed(send({ id: 't1', from: 'al', to: 'ever-news-liaison' }), send({ id: 't2', from: 'al', to: 'Build widgets' }), receive({ by: 'nw' }), receive({ by: 'nl' }))
    expect(items().map((i) => [i.to, i.delivery])).toEqual([[person('news-liaison'), 'confirmed'], [person('news-worker'), 'confirmed']])
  })
  it('keeps a sent message with no received copy as unconfirmed', () => {
    feed(s, ok)
    expect(items()).toMatchObject([{ delivery: 'unconfirmed', to: person('news-liaison') }])
  })
  it('marks a refused send as failed', () => {
    feed(s, fx.toolResult('t1', { success: false }, { sessionId: 'al' }))
    expect(items()).toMatchObject([{ delivery: 'failed' }])
  })
  it('does not repeat messages when a copied session replays old records', () => {
    feed(s, ok, r, fx.agentSetting('ever-admin-liaison', 'copy'),
      send({ id: 't1', from: 'copy', to: 'ever-news-liaison' }), fx.sentOk('t1', 'm1', { sessionId: 'copy' }),
      receive({ by: 'copy2', msgId: 'm1', min: 1 }))
    expect(items()).toHaveLength(1)
  })
  it('ignores messages to subagents, by id and by name', () => {
    feed(fx.toolUse('Agent', { name: 'helper' }, { sessionId: 'aw', cwd: ADMIN }),
      send({ id: 't1', from: 'aw', to: 'helper' }), send({ id: 't2', from: 'aw', to: 'a0123456789abcdef' }))
    expect(items()).toEqual([])
  })
  it('finds the recipient by name with a reference, and by socket address', () => {
    feed(send({ id: 't1', from: 'nw', to: 'Fix login [b77db8]', cwd: NEWS }))
    expect(items()).toMatchObject([{ from: person('news-worker'), to: person('admin-worker') }])
    feed(send({ id: 't2', from: 'aw', to: 'Build widgets', text: 'Yes', min: 1 }), receive({ by: 'nw', text: 'Yes', min: 1, name: 'Fix login', from: 'uds:/s/aw.sock' }),
      send({ id: 't3', from: 'nw', to: 'uds:/s/aw.sock', text: 'Thanks', min: 2, cwd: NEWS }))
    expect(items()[2]).toMatchObject({ to: person('admin-worker'), delivery: 'unconfirmed' })
  })
  it('shows an unknown recipient by its raw address', () => {
    feed(send({ id: 't1', from: 'al', to: 'uds:/s/gone.sock' }))
    expect(items()).toMatchObject([{ kind: 'cross', to: { type: 'outside', name: 'uds:/s/gone.sock' } }])
  })
  it('names an ever-tower session as outside and keeps the message', () => {
    feed(fx.userTurn('x', { sessionId: 'tw', cwd: '/x/ever-tower' }), fx.agentName('Tower work', 'tw'),
      send({ id: 't1', from: 'tw', to: 'ever-news-liaison', cwd: '/x/ever-tower' }))
    expect(items()).toMatchObject([{ kind: 'cross', from: { type: 'outside', name: 'Tower work' }, to: person('news-liaison') }])
  })
  it('drops messages between two outside sessions', () => {
    feed(send({ id: 't1', from: 'tw', to: 'someone', cwd: '/x/ever-tower' }))
    expect(items()).toEqual([])
  })
  it('marks same-repo messages as within', () => {
    feed(send({ id: 't1', from: 'aw', to: 'ever-admin-liaison' }))
    expect(items()).toMatchObject([{ kind: 'within', from: person('admin-worker'), to: person('admin-liaison') }])
  })
  it('keeps a person when the session later works in another folder', () => {
    feed(fx.userTurn('x', { sessionId: 'aw', cwd: '/tmp/elsewhere' }))
    joiner.flush()
    expect(joiner.personForSession('aw')).toBe('admin-worker')
    expect(joiner.personForSession('unknown')).toBeNull()
  })
  it('still has everything after a restart', () => {
    feed(s, ok); joiner.flush()
    joiner = createJoiner(store)
    feed(r)
    expect(items()).toMatchObject([{ id: 't1', delivery: 'confirmed' }])
  })
})

describe('notes', () => {
  const note = { section: 'user' as const, text: '2026-01-02 Pick a colour', date: '2026-01-02', edited: false }
  it('gives every note of a liaison to the worker, never to you', () => {
    joiner.applyNote('ever-news', note, at(5), false)
    joiner.applyNote('ever-news', { ...note, section: 'info', text: 'Started', edited: true }, at(6), false)
    expect(items()).toMatchObject([
      { kind: 'within', via: 'note', at: at(5), dateOnly: false, from: person('news-liaison'), to: person('news-worker'), delivery: null, edited: false, forYou: null },
      { from: person('news-liaison'), to: person('news-worker'), edited: true, isInfo: true }])
  })
  it('uses the written date for notes that existed on the first run', () => {
    joiner.applyNote('ever-news', note, at(5), true)
    expect(items()).toMatchObject([{ dateOnly: true, at: new Date('2026-01-02T00:00:00').toISOString() }])
  })
  it('credits the worker when only the worker touched the inbox', () => {
    const touch = (sessionId: string) => joiner.apply({ type: 'inboxTouch', sessionId, at: at(5) })
    touch('nw')
    joiner.applyNote('ever-news', note, at(5), false)
    expect(items()[0]).toMatchObject({ from: person('news-worker'), to: { type: 'you' }, forYou: 'open' })
    joiner.applyNote('ever-news', { ...note, section: 'info', text: 'Merged' }, at(5), false)
    expect(items()[1]).toMatchObject({ from: person('news-worker'), to: person('news-liaison') })
    touch('nl')
    expect(items()[0]).toMatchObject({ from: person('news-liaison'), to: person('news-worker'), forYou: null })
  })
})

describe('updates', () => {
  const recap = (id: string, text: string, min: number, cwd = ADMIN) => fx.recap(text, { sessionId: id, at: at(min), cwd })
  it('shows short updates from workers only, without repeats', () => {
    feed(recap('aw', 'Built it. Next, wait.', 1), recap('aw', 'Built it. Next, answer me.', 2), recap('al', 'Asked Nora.', 3),
      recap('aw', 'Fixed it.', 4), recap('tw', 'Other project.', 5, '/x/ever-tower'))
    expect(items()).toMatchObject([
      { kind: 'update', via: 'recap', text: 'Built it.', at: at(1), from: person('admin-worker'), to: null, delivery: null },
      { text: 'Fixed it.' }])
  })
})
