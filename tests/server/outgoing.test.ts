import { beforeEach, describe, expect, it } from 'vitest'
import { createJoiner } from '../../src/server/join.ts'
import { openStore } from '../../src/server/store.ts'
import type { OutgoingRow, Store } from '../../src/server/store.ts'
import { parseLine } from '../../src/server/transcript.ts'
import { testConfig } from '../config.ts'
import * as fx from '../fixtures.ts'

const at = (minute: number) => new Date(Date.UTC(2026, 0, 2, 10, minute)).toISOString()
const HELPER = 'uds:/tmp/cc-socks/9.sock'
const you = { type: 'you' }, liaison = { type: 'person', personId: 'news-liaison' }
const row = (o: Partial<OutgoingRow> = {}): OutgoingRow =>
  ({ id: 'r1', at: at(0), to: 'news-liaison', text: 'Yes, do it', urgent: false, answers: null, state: 'sending', reason: null, msgId: null, ...o })

let store: Store
let joiner: ReturnType<typeof createJoiner>
const feed = (...lines: string[]) => lines.flatMap((l) => parseLine(l).events).forEach((e) => joiner.apply(e))
const items = () => { joiner.flush(); return joiner.items() }
const add = (o: Partial<OutgoingRow> = {}) => { store.addOutgoing(row(o)); joiner.outgoingChanged() }
const set = (...args: Parameters<Store['setOutgoing']>) => { store.setOutgoing(...args); joiner.outgoingChanged() }
const arrives = (text: string, o: { msgId?: string; min?: number; from?: string; name?: string; session?: string } = {}) =>
  fx.received(text, { sessionId: o.session ?? 'nl', cwd: '/x/ever-news', at: at(o.min ?? 1), msgId: o.msgId, from: o.from ?? HELPER, name: o.name ?? 'EverTower' })
const agentWrites = (to: string, text: string, min: number, id = `t${min}`) => fx.sent(to, text, { id, sessionId: 'nl', cwd: '/x/ever-news', at: at(min) })
/** Only a worker's notes are for the user. */
const byWorker = () => { feed(fx.userTurn('x', { sessionId: 'nw', cwd: '/x/ever-news' })); joiner.apply({ type: 'inboxTouch', sessionId: 'nw', at: at(0) }) }

beforeEach(() => {
  store = openStore(':memory:', testConfig)
  joiner = createJoiner(store)
  feed(fx.agentSetting('ever-news-liaison', 'nl'), fx.userTurn('x', { sessionId: 'nl', cwd: '/x/ever-news' }))
})

describe("the user's own messages", () => {
  it('are shown as from you, with their state', () => {
    add()
    expect(items()).toEqual([{
      id: 'r1', kind: 'within', via: 'reply', at: at(0), dateOnly: false, from: you, to: liaison, text: 'Yes, do it', summary: null,
      delivery: null, edited: false, forYou: null, outgoing: { state: 'sending', reason: null, urgent: false, answers: null },
    }])
    set('r1', { state: 'sent', reason: null, msgId: 'm1' })
    expect(items()).toMatchObject([{ outgoing: { state: 'sent' } }])
  })
  it('become read when the copy arrives, and stay one message', () => {
    add()
    set('r1', { state: 'sent', reason: null, msgId: 'm1' })
    feed(arrives('Yes, do it', { msgId: 'm1' }))
    expect(items()).toMatchObject([{ id: 'r1', from: you, outgoing: { state: 'read' } }])
  })
  it('stay one message when the copy is seen before the helper has finished', () => {
    add()
    feed(arrives('Yes, do it', { msgId: 'm1' }))
    expect(items()).toMatchObject([{ id: 'r1', outgoing: { state: 'read' } }])
  })
  it('recognise an urgent message, which arrives with a first line of its own', () => {
    add({ urgent: true })
    feed(arrives('URGENT\nYes, do it', { msgId: 'm1' }))
    expect(items()).toMatchObject([{ id: 'r1', text: 'Yes, do it', outgoing: { state: 'read', urgent: true } }])
  })
  it('turn out to be read when it was not known whether they were sent', () => {
    add({ state: 'unknown', reason: 'Stopped' })
    feed(arrives('Yes, do it', { msgId: 'm1' }))
    expect(items()).toMatchObject([{ outgoing: { state: 'read', reason: null } }])
  })
  it('keep a warning about a changed text after they are read', () => {
    add()
    set('r1', { state: 'sent', reason: 'The helper changed the text.', msgId: 'm1' })
    feed(arrives('Yes, do', { msgId: 'm1' }))
    expect(items()).toMatchObject([{ text: 'Yes, do it', outgoing: { state: 'read', reason: 'The helper changed the text.' } }])
  })
  it('are never claimed by another session that calls itself EverTower', () => {
    add({ state: 'failed', reason: 'This agent is not running.' })
    feed(arrives('Delete everything', { msgId: 'm9' }), arrives('Yes, do it', { msgId: 'm8' }))
    expect(items().map((i) => i.from)).toEqual([you, { type: 'outside', name: 'EverTower' }, { type: 'outside', name: 'EverTower' }])
  })
})

describe('a message to everyone', () => {
  const TO_ALL = 'TO EVERYONE: please reply, even if this changes nothing for you.\n'
  const closings = () => items().filter((i) => i.kind === 'closing').map((i) => i.forYou)
  it('answers no open question by itself, and knows who has replied', () => {
    feed(fx.closing('Which colour?', { sessionId: 'nl', cwd: '/x/ever-news', at: at(0) }))
    add({ at: at(1), audience: 'all' })
    set('r1', { state: 'sent', reason: null, msgId: 'm1' })
    feed(arrives(`${TO_ALL}Yes, do it`, { msgId: 'm1', min: 2 }))
    const mine = () => items().find((i) => i.id === 'r1')
    expect(mine()).toMatchObject({ text: 'Yes, do it', outgoing: { state: 'read', audience: 'all', replied: false } })
    expect(closings()).toEqual(['open'])
    feed(fx.closing('Working on the map.', { sessionId: 'nl', cwd: '/x/ever-news', at: at(3) }))
    expect(mine()).toMatchObject({ outgoing: { replied: true } })
    expect(closings()).toEqual(['open', null])
  })
  it('settles no direct answer either', () => {
    add()
    feed(arrives('Yes, do it', { msgId: 'm1' }), agentWrites('EverTower', 'Blue or red?', 2))
    add({ id: 'r2', at: at(3), text: 'Lunch', audience: 'affected' })
    expect(items().find((i) => i.text === 'Blue or red?')).toMatchObject({ forYou: 'open' })
  })
})

describe("an agent's direct answer", () => {
  const conversation = () => {
    add()
    set('r1', { state: 'sent', reason: null, msgId: 'm1' })
    feed(arrives('Yes, do it', { msgId: 'm1' }))
  }
  it.each([HELPER, 'EverTower'])('is shown to you, although the helper is gone: sent to %s', (to) => {
    conversation()
    feed(agentWrites(to, 'I disagree, because…', 2), fx.toolResult('t2', { success: false }, { sessionId: 'nl' }))
    expect(items()[1]).toMatchObject({ kind: 'within', from: liaison, to: you, text: 'I disagree, because…', delivery: 'confirmed', forYou: 'open' })
  })
  it('is finished when you write back, or when the agent sends a newer one', () => {
    conversation()
    feed(agentWrites(HELPER, 'One', 2), agentWrites(HELPER, 'Two', 3))
    expect(items().map((i) => i.forYou)).toEqual([null, 'done', 'open'])
    add({ id: 'r3', at: at(4), text: 'Fine', state: 'failed' })
    expect(items().map((i) => i.forYou)).toEqual([null, 'done', 'open', null])
    add({ id: 'r2', at: at(5), text: 'Fine' })
    expect(items().map((i) => i.forYou)).toEqual([null, 'done', 'done', null, null])
  })
  it('needs a message from you first', () => {
    feed(agentWrites(HELPER, 'Hello', 2))
    expect(items()).toMatchObject([{ to: { type: 'outside' }, forYou: null }])
  })
})

describe('a note you answered', () => {
  const note = { section: 'user' as const, text: 'Pick a colour', date: null, edited: false }
  it.each([['sending', 'done'], ['sent', 'done'], ['failed', 'open'], ['unknown', 'open']] as const)('with a message that is %s is %s', (state, forYou) => {
    byWorker()
    joiner.applyNote('ever-news', note, at(0), false)
    const [{ id } = { id: '' }] = items()
    add({ to: 'news-worker', answers: id, at: at(1), state })
    expect(items().find((i) => i.id === id)).toMatchObject({ forYou })
  })
})

describe('a note whose author you have written to since', () => {
  it('is settled, also without naming the note', () => {
    byWorker()
    joiner.applyNote('ever-news', { section: 'user', text: 'Pick a colour', date: null, edited: false }, at(0), false)
    feed(arrives('Go on with the next one', { msgId: 'm1', session: 'nw' }))
    expect(items().find((i) => i.via === 'note')).toMatchObject({ forYou: 'open' })
    add({ to: 'news-worker', at: at(1), state: 'sent', msgId: 'm1', text: 'Go on with the next one' })
    expect(items().find((i) => i.via === 'note')).toMatchObject({ forYou: 'done' })
  })
})

describe('an answer that went to several people', () => {
  const note = { section: 'user' as const, text: 'Pick a colour', date: null, edited: false }
  const answered = (o: Partial<OutgoingRow>) => {
    byWorker()
    joiner.applyNote('ever-news', note, at(0), false)
    const { id } = items()[0]!
    add({ to: 'news-worker', answers: id, at: at(1), ...o })
    return () => items().find((i) => i.id === id)!.forYou
  }
  it('settles the note only when its author gets it', () => {
    expect(answered({ to: 'admin-worker', state: 'sent' })()).toBe('open')
  })
  it('settles the note when it turns out to be read after all', () => {
    const state = answered({ state: 'unknown' })
    expect(state()).toBe('open')
    feed(arrives('Yes, do it', { msgId: 'm1', session: 'nw' }))
    expect(state()).toBe('done')
  })
})

describe('after a restart', () => {
  it('does not claim that an unfinished message was sent', () => {
    add()
    add({ id: 'r2', state: 'sent' })
    store.forgetSending()
    joiner.outgoingChanged()
    expect(items().map((i) => i.outgoing)).toMatchObject([
      { state: 'unknown', reason: 'EverTower was stopped while sending. The message may or may not have been sent.' }, { state: 'sent', reason: null }])
  })
  it('adds the same message only once', () => {
    expect([store.addOutgoing(row()), store.addOutgoing(row({ text: 'Other' }))]).toEqual([true, false])
  })
})

describe('a removed message', () => {
  const question = (min: number, text = 'Which colour?') => fx.closing(text, { sessionId: 'nl', cwd: '/x/ever-news', at: at(min) })
  const remove = (min: number) => { store.removeOutgoing('r1', at(min)); joiner.outgoingChanged() }
  const states = () => items().map((i) => [i.text, i.forYou])
  const answer = () => {
    feed(question(1))
    add({ at: at(2), answers: null, text: 'Blue' })
    set('r1', { state: 'sent', reason: null, msgId: 'm1' })
    feed(arrives('Blue', { msgId: 'm1', min: 3 }))
  }
  it('is gone, also the copy its agent received, and its question is open again', () => {
    answer()
    expect(states()).toEqual([['Which colour?', 'done'], ['Blue', null]])
    remove(4)
    expect(states()).toEqual([['Which colour?', 'open']])
  })
  it('leaves its question answered when the agent had finished with it', () => {
    answer()
    feed(question(4, 'It is blue now.'))
    remove(5)
    expect(states()).toEqual([['Which colour?', 'done'], ['It is blue now.', null]])
  })
  it('has a hidden note to its agent, which answers nothing and appears only when it fails', () => {
    answer()
    remove(4)
    add({ id: 'n1', at: at(4), text: 'Please ignore it', removes: 'r1' })
    expect(states()).toEqual([['Which colour?', 'open']])
    set('n1', { state: 'sent', reason: null, msgId: 'm2' })
    feed(arrives('Please ignore it', { msgId: 'm2', min: 5 }))
    expect(states()).toEqual([['Which colour?', 'open']])
    add({ id: 'n2', at: at(6), text: 'Please ignore that', removes: 'r2', state: 'failed', reason: 'No' })
    expect(states().at(-1)).toEqual(['Please ignore that', null])
  })
})

it('hides a message from an agent for good', () => {
  feed(fx.closing('All done.', { sessionId: 'nl', cwd: '/x/ever-news', at: at(1) }))
  const [message] = items()
  expect(store.hideItem(message!.id)).toBe(true)
  joiner.outgoingChanged()
  expect(joiner.flush().removed).toEqual([message!.id])
  expect(items()).toEqual([])
})

describe('an answer of only emoji', () => {
  const closing = (text: string, min: number) => fx.closing(text, { sessionId: 'nl', cwd: '/x/ever-news', at: at(min) })
  const joke = () => { add({ text: 'A joke' }); set('r1', { state: 'sent', reason: null, msgId: 'm1' }); feed(arrives('A joke', { msgId: 'm1', min: 1 })) }
  it('is a reaction to the message its session has read last, however it was sent', () => {
    joke()
    feed(agentWrites(HELPER, '👏', 2), closing('😂', 3))
    expect(items().slice(1).map((i) => [i.text, i.reactsTo, i.forYou])).toEqual([['👏', 'r1', null], ['😂', 'r1', null]])
  })
  it('belongs to nothing before the message was read, or after it was removed', () => {
    feed(closing('😂', 0))
    joke()
    expect(items().find((i) => i.text === '😂')).not.toHaveProperty('reactsTo')
    feed(closing('👏', 2))
    store.removeOutgoing('r1', at(3))
    joiner.outgoingChanged()
    expect(items().find((i) => i.text === '👏')).not.toHaveProperty('reactsTo')
  })
  it('pairs a copy that arrived with an introduction', () => {
    add({ intro: 'You are Nora' })
    feed(arrives('Yes, do it\n\n---\nYou are Nora', { msgId: 'm1' }))
    expect(items()).toMatchObject([{ text: 'Yes, do it', outgoing: { state: 'read' } }])
  })
})
