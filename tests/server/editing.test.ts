import { beforeEach, expect, it, vi } from 'vitest'
import type { SendOutcome } from '../../src/server/courier.ts'
import { createJoiner } from '../../src/server/join.ts'
import { createOutbox } from '../../src/server/outbox.ts'
import type { NewMessage } from '../../src/server/outbox.ts'
import { openStore } from '../../src/server/store.ts'
import type { Store } from '../../src/server/store.ts'
import type { PersonState } from '../../src/shared/types.ts'
import { testConfig } from '../config.ts'

const running = (personId: string, ...sessions: string[]): PersonState => ({ personId, status: sessions.length ? 'idle' : 'offline', sessions })
const liaison = { personId: 'news-liaison', session: 'ever-news-liaison' }
const worker = { personId: 'news-worker', session: 'Build widgets' }
const message = (o: Partial<NewMessage> = {}): NewMessage => ({ id: 'a', to: [liaison], text: 'Make it blue', urgent: false, answers: null, ...o })
let count = 0
const courier = vi.fn<(to: string, text: string) => Promise<SendOutcome>>()
let store: Store
let states: PersonState[]
const open = () => createOutbox({ store, courier, states: () => states, onChange: () => {} })
let outbox: ReturnType<typeof open>
beforeEach(() => {
  courier.mockReset().mockImplementation(async () => ({ ok: true, msgId: `m${count += 1}`, exact: true }))
  store = openStore(':memory:', testConfig)
  states = [running('news-liaison', 'ever-news-liaison'), running('news-worker', 'Build widgets')]
  outbox = open()
})
const sent = () => courier.mock.calls.map(([to, text]) => `${to}: ${text}`)
const shown = () => {
  const joiner = createJoiner(store)
  joiner.flush()
  return joiner.items().filter((i) => i.outgoing).map((i) => ({ id: i.id, text: i.text, ...i.outgoing }))
}

it('asks the agent to wait, and sends the new version in place of the old one', async () => {
  await outbox.send(message())
  expect(shown()).toMatchObject([{ canEdit: true }])
  await outbox.hold('a')
  expect(sent()[1]).toMatch(/^ever-news-liaison: WAIT[\s\S]*> Make it blue[\s\S]*Don’t act on it/)
  expect(shown()).toMatchObject([{ id: 'a:news-liaison', editing: 'sent' }])
  await outbox.send(message({ id: 'b', text: 'Make it green', replaces: 'a' }))
  expect(sent()[2]).toMatch(/NEW VERSION: this replaces my earlier message that began with “Make it blue”[\s\S]*Make it green/)
  expect(shown()).toMatchObject([{ id: 'b:news-liaison', text: 'Make it green', edited: true, canEdit: true }])
})
it('tells the agent that the old version counts when the user keeps it', async () => {
  await outbox.send(message())
  await outbox.hold('a')
  await outbox.release('a')
  expect(sent()[2]).toMatch(/not changing this message after all[\s\S]*> Make it blue/)
  expect(shown()).toMatchObject([{ text: 'Make it blue', canEdit: true }])
  expect(shown()[0]!.editing).toBeUndefined()
  await outbox.release('a')
  expect(courier).toHaveBeenCalledTimes(3)
})
it('asks once, also when it is asked twice', async () => {
  await outbox.send(message())
  await outbox.hold('a')
  await outbox.hold('a')
  expect(courier).toHaveBeenCalledTimes(2)
})
it('sends the new version only after the note to wait', async () => {
  await outbox.send(message())
  let told!: (o: SendOutcome) => void
  courier.mockImplementationOnce(() => new Promise((done) => { told = done }))
  const holding = outbox.hold('a')
  const sending = outbox.send(message({ id: 'b', text: 'Green', replaces: 'a' }))
  await new Promise((done) => setTimeout(done, 5))
  expect(courier).toHaveBeenCalledTimes(2)
  told({ ok: true, msgId: 'w', exact: true })
  await Promise.all([holding, sending])
  expect(sent()[2]).toContain('NEW VERSION')
})
it('says who could not be asked to wait', async () => {
  await outbox.send(message({ to: [liaison, worker] }))
  states[1] = running('news-worker')
  await outbox.hold('a')
  expect(courier).toHaveBeenCalledTimes(3)
  expect(shown()).toMatchObject([{ editing: 'sent' }, { editing: 'untold' }])
  await outbox.release('a')
  expect(courier).toHaveBeenCalledTimes(4)
})
it('simply edits a message that was never sent', async () => {
  courier.mockResolvedValueOnce({ ok: false, reason: 'No', unknown: false })
  await outbox.send(message())
  await outbox.hold('a')
  expect(shown()).toMatchObject([{ editing: 'unneeded' }])
  await outbox.send(message({ id: 'b', text: 'Green', replaces: 'a' }))
  expect(courier).toHaveBeenCalledTimes(2)
  expect(sent()[1]).not.toContain('NEW VERSION')
  expect(shown()).toHaveLength(1)
})
it('tells someone who no longer gets it to ignore the old version', async () => {
  await outbox.send(message({ to: [liaison, worker] }))
  await outbox.hold('a')
  await outbox.send(message({ id: 'b', text: 'Green', replaces: 'a' }))
  expect(sent().slice(4).toSorted()).toEqual([expect.stringMatching(/^Build widgets: I have removed/), expect.stringMatching(/^ever-news-liaison: .*[\s\S]*NEW VERSION/)])
  expect(shown()).toMatchObject([{ id: 'b:news-liaison' }])
})
it('goes on after a restart in the middle', async () => {
  await outbox.send(message())
  courier.mockImplementationOnce(() => new Promise(() => {}))
  void outbox.hold('a')
  outbox = open()
  expect(shown()).toMatchObject([{ editing: 'untold' }])
  await outbox.send(message({ id: 'b', text: 'Green', replaces: 'a' }))
  expect(shown()).toMatchObject([{ id: 'b:news-liaison', edited: true }])
})
it('refuses what can’t be edited, and what isn’t being edited', async () => {
  expect(() => outbox.hold('nothing')).toThrow(/no longer exists/)
  await outbox.send(message())
  expect(() => outbox.send(message({ id: 'x', replaces: 'a' }))).toThrow(/isn’t being edited/)
  await outbox.send(message({ id: 'b', text: 'And quickly' }))
  expect(() => outbox.hold('a')).toThrow(/something newer/)
  expect(shown().map((s) => s.canEdit)).toEqual([undefined, true])
  courier.mockImplementationOnce(() => new Promise(() => {}))
  void outbox.send(message({ id: 'c' }))
  expect(() => outbox.hold('c')).toThrow(/still being sent/)
})

it('never leaves someone out who has the old version and can’t be reached', async () => {
  await outbox.send(message({ to: [liaison, worker] }))
  await outbox.hold('a')
  states[1] = running('news-worker')
  expect(() => outbox.send(message({ id: 'b', text: 'Green', replaces: 'a' }))).toThrow(/Sam W News got the old version, but can’t be reached/)
  expect(shown().map((s) => s.id)).toEqual(['a:news-liaison', 'a:news-worker'])
})
it('does not speak of an earlier message to a session that never had one', async () => {
  states[1] = running('news-worker', 'Build widgets', 'Other')
  await outbox.send(message({ to: [worker] }))
  await outbox.hold('a')
  await outbox.send(message({ id: 'b', to: [{ ...worker, session: 'Other' }], text: 'Green', replaces: 'a' }))
  expect(sent().slice(2).toSorted()).toEqual([expect.stringMatching(/^Build widgets: I have removed/), expect.not.stringContaining('NEW VERSION')])
})
it('can still free the agent when the new version did not arrive', async () => {
  await outbox.send(message())
  await outbox.hold('a')
  courier.mockResolvedValueOnce({ ok: false, reason: 'No', unknown: false })
  await outbox.send(message({ id: 'b', text: 'Green', replaces: 'a' }))
  expect(shown()).toMatchObject([{ id: 'b:news-liaison', state: 'failed', edited: true, canEdit: true }])
  await outbox.hold('b')
  await outbox.send(message({ id: 'c', text: 'Red', replaces: 'b' }))
  expect(sent().at(-1)).toMatch(/NEW VERSION.*“Make it blue”[\s\S]*Red/)
  await outbox.hold('c')
  courier.mockResolvedValueOnce({ ok: false, reason: 'No', unknown: false })
  await outbox.send(message({ id: 'd', text: 'Pink', replaces: 'c' }))
  await outbox.withdraw('d')
  expect(sent().at(-1)).toMatch(/I have removed[\s\S]*> Red/)
})
it('does not take an earlier note to wait for a new one', async () => {
  await outbox.send(message())
  await outbox.hold('a')
  await outbox.release('a')
  states[0] = running('news-liaison')
  await new Promise((done) => setTimeout(done, 2))
  await outbox.hold('a')
  expect(shown()).toMatchObject([{ editing: 'untold' }])
})
it('sends notes about a message one after the other', async () => {
  await outbox.send(message())
  await outbox.hold('a')
  let told!: (o: SendOutcome) => void
  courier.mockImplementationOnce(() => new Promise((done) => { told = done }))
  const all = [outbox.release('a'), outbox.withdraw('a')]
  await new Promise((done) => setTimeout(done, 5))
  expect(courier).toHaveBeenCalledTimes(3)
  told({ ok: true, msgId: 'r', exact: true })
  await Promise.all(all)
  expect(sent().slice(2)).toEqual([expect.stringContaining('not changing'), expect.stringContaining('I have removed')])
})
it('says when someone who waits could not be told to go on', async () => {
  await outbox.send(message())
  await outbox.hold('a')
  states[0] = running('news-liaison')
  await outbox.release('a')
  expect(shown()).toMatchObject([{ id: 'a:news-liaison' }, { state: 'failed', reason: expect.stringContaining('tell it to go on') }])
})
it('asks an agent in pi to wait at once, but never before it has the message', async () => {
  const pi = { send: vi.fn(async (_s: string, m: { id: string; text: string; urgent: boolean }): Promise<SendOutcome> => ({ ok: true, msgId: m.id, exact: true })) }
  states[0] = { ...states[0]!, consoles: [{ sessionId: 'p1', name: 'ever-news-liaison', status: 'working', tool: 'pi' }] } as PersonState
  outbox = createOutbox({ store, courier, pi, states: () => states, onChange: () => {} })
  await outbox.send(message())
  await outbox.hold('a')
  store.addReceipt({ key: 'k', sessionId: 'p1', at: new Date().toISOString(), msgId: 'a:news-liaison', fromAddress: 'pi', fromName: 'EverTower', text: 'x' })
  await outbox.release('a')
  await new Promise((done) => setTimeout(done, 2))
  await outbox.hold('a')
  expect(pi.send.mock.calls.map(([, m]) => m.urgent)).toEqual([false, false, false, true])
  expect(pi.send.mock.calls[3]![1].text).not.toContain('URGENT')
})
