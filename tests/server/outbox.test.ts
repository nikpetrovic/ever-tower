import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SendOutcome } from '../../src/server/courier.ts'
import { introductionFor } from '../../src/server/introduction.ts'
import { createOutbox } from '../../src/server/outbox.ts'
import type { NewMessage } from '../../src/server/outbox.ts'
import { openStore } from '../../src/server/store.ts'
import type { Store } from '../../src/server/store.ts'
import type { PersonState } from '../../src/shared/types.ts'
import { sentText } from '../../src/shared/broadcast.ts'
import { testConfig } from '../config.ts'

const ok: SendOutcome = { ok: true, msgId: 'm1', exact: true }
const running = (personId: string, ...sessions: string[]): PersonState => ({ personId, status: sessions.length ? 'idle' : 'offline', sessions })
const liaison = { personId: 'news-liaison', session: 'ever-news-liaison' }
const worker = { personId: 'news-worker', session: 'Build widgets' }
const message = (o: Partial<NewMessage> = {}): NewMessage => ({ id: 'a', to: [liaison], text: 'Yes', urgent: false, answers: null, ...o })

let store: Store
const states = [running('news-liaison', 'ever-news-liaison'), running('news-worker', 'Build widgets', 'Same', 'Same'), running('admin-worker')]
const onChange = vi.fn()
const outboxWith = (courier: (to: string, text: string) => Promise<SendOutcome>) => createOutbox({ store, courier, states: () => states, onChange })
const rows = () => store.facts().outgoing
beforeEach(() => { store = openStore(':memory:', testConfig); onChange.mockClear() })

describe('outbox', () => {
  it('saves the message first and records the result afterwards', async () => {
    let finish!: (o: SendOutcome) => void
    const sending = outboxWith(() => new Promise((done) => { finish = done })).send(message({ answers: 'note1' }))
    expect(rows()).toMatchObject([{ id: 'a:news-liaison', to: 'news-liaison', text: 'Yes', answers: 'note1', state: 'sending' }])
    expect(onChange).toHaveBeenCalledTimes(1)
    finish(ok)
    await sending
    expect(rows()).toMatchObject([{ state: 'sent', msgId: 'm1', reason: null }])
    expect(onChange).toHaveBeenCalledTimes(2)
  })
  it('sends to everyone at the same time, and one failure does not stop the others', async () => {
    const courier = vi.fn(async (to: string): Promise<SendOutcome> => {
      if (to === 'Build widgets') throw new Error('broken')
      return ok
    })
    await outboxWith(courier).send(message({ to: [worker, liaison] }))
    expect(courier.mock.calls.map(([to]) => to)).toEqual(['Build widgets', 'ever-news-liaison'])
    expect(rows().map((r) => [r.to, r.state, r.reason])).toEqual([['news-worker', 'unknown', 'broken'], ['news-liaison', 'sent', null]])
  })
  it('asks for a short answer only in the conversation that Signal is in', async () => {
    store.saveConversation({ id: 'chat-1', name: 'Phone', members: ['signal', 'news-liaison'], updates: 'none' })
    store.saveConversation({ id: 'chat-2', name: 'Mac', members: ['news-liaison'], updates: 'none' })
    const courier = vi.fn(async (_to: string, _text: string) => ok)
    const outbox = outboxWith(courier)
    await outbox.send(message({ chat: 'chat-1' }))
    await outbox.send(message({ id: 'b', chat: 'chat-2' }))
    await outbox.send(message({ id: 'c' }))
    await outbox.send(message({ id: 'd', chat: 'chat-1', urgent: true }))
    expect(courier.mock.calls.map(([, text]) => text.includes('ON MY PHONE'))).toEqual([true, false, false, true])
    expect(courier.mock.calls[0]![1]).toContain('“FOR MY PHONE:”')
    // Kept, because the agent's copy is recognised by its exact text.
    expect(rows().map((r) => sentText(r))).toEqual(courier.mock.calls.map(([, text]) => text))
  })
  it('sends the same message once, however often it is asked', async () => {
    const courier = vi.fn(async () => ok)
    const outbox = outboxWith(courier)
    await Promise.all([outbox.send(message()), outbox.send(message())])
    await outbox.send(message())
    expect(courier).toHaveBeenCalledTimes(1)
  })
  it('accepts a repeated request even when the agent has closed since', async () => {
    const outbox = outboxWith(async () => ok)
    await outbox.send(message())
    states[0] = running('news-liaison')
    await expect(outbox.send(message())).resolves.toBeUndefined()
    states[0] = running('news-liaison', 'ever-news-liaison')
  })
  it('settles what was being sent when EverTower stopped', () => {
    store.addOutgoing({ id: 'old', at: '2026-01-02T10:00:00.000Z', to: 'news-liaison', text: 'x', urgent: false, answers: null, state: 'sending', reason: null, msgId: null })
    outboxWith(async () => ok)
    expect(rows()).toMatchObject([{ state: 'unknown' }])
  })
  it('puts URGENT in front of an urgent message, and keeps the text as it was typed', async () => {
    const courier = vi.fn(async () => ok)
    await outboxWith(courier).send(message({ text: 'Stop  now', urgent: true }))
    expect(courier).toHaveBeenCalledWith('ever-news-liaison', 'URGENT\nStop  now')
    expect(rows()).toMatchObject([{ text: 'Stop  now', urgent: true }])
  })
  it.each<[SendOutcome, string, string | null]>([
    [{ ok: false, reason: 'This agent is not running.', unknown: false }, 'failed', 'This agent is not running.'],
    [{ ok: false, reason: 'Cut off.', unknown: true }, 'unknown', 'Cut off.'],
    [{ ok: true, msgId: 'm1', exact: false }, 'sent', 'The helper changed something while sending. Check in the agent’s terminal what arrived.'],
  ])('records %o', async (outcome, state, reason) => {
    await outboxWith(async () => outcome).send(message())
    expect(rows()).toMatchObject([{ state, reason }])
  })
  it.each([
    ['is not running', { personId: 'admin-worker', session: 'Fix login' }, /not running/],
    ['has another session now', { personId: 'news-liaison', session: 'old name' }, /not running/],
    ['has two sessions with one name', { personId: 'news-worker', session: 'Same' }, /\/rename/],
  ])('sends nothing to anyone when one receiver %s', (_, receiver, reason) => {
    const courier = vi.fn(async () => ok)
    expect(() => outboxWith(courier).send(message({ to: [liaison, receiver] }))).toThrow(reason)
    expect(courier).not.toHaveBeenCalled()
    expect(rows()).toEqual([])
  })
})

describe('a message to an agent that is asleep', () => {
  const asleep = { sessionId: 's-old', name: 'Fix login', lastUsed: '2026-01-02T10:00:00.000Z' }
  const sleeper = { personId: 'admin-worker', session: 'Fix login', wake: 's-old' }
  const now: PersonState[] = [{ ...running('admin-worker'), asleep }, running('news-liaison', 'ever-news-liaison')]
  const setup = (woken: { ok: true; name: string } | { ok: false; reason: string }) => {
    const courier = vi.fn(async (_to: string, _text: string): Promise<SendOutcome> => ok)
    const wake = vi.fn(async (_id: string) => woken)
    return { courier, wake, outbox: createOutbox({ store, courier, wake, states: () => now, onChange }) }
  }

  it('wakes it first, and goes to the name it has then', async () => {
    const { courier, wake, outbox } = setup({ ok: true, name: 'Login, part 2' })
    await outbox.send(message({ to: [sleeper] }))
    expect(wake).toHaveBeenCalledExactlyOnceWith('s-old')
    expect(courier).toHaveBeenCalledExactlyOnceWith('Login, part 2', expect.stringContaining('Yes'))
    expect(rows()).toMatchObject([{ state: 'sent', session: 'Login, part 2' }])
  })
  it('is not sent when it does not wake up', async () => {
    const { courier, outbox } = setup({ ok: false, reason: 'The agent didn’t wake up in time.' })
    await outbox.send(message({ to: [sleeper, liaison] }))
    expect(courier.mock.calls.map(([to]) => to)).toEqual(['ever-news-liaison'])
    expect(rows().map((r) => [r.state, r.reason])).toEqual([['failed', 'The agent didn’t wake up in time.'], ['sent', null]])
  })
  it('wakes nobody without being asked to, and no other session', () => {
    const { wake, outbox } = setup({ ok: true, name: 'x' })
    expect(() => outbox.send(message({ to: [{ personId: 'admin-worker', session: 'Fix login' }] }))).toThrow(/not running/)
    expect(() => outbox.send(message({ to: [{ ...sleeper, wake: 'other' }] }))).toThrow(/not running/)
    expect(wake).not.toHaveBeenCalled()
    expect(rows()).toEqual([])
  })
  it('asks for a summary for the phone only when there is one', () => {
    const [person] = testConfig.people
    expect(introductionFor(person!, testConfig.people)).not.toContain('FOR MY PHONE:')
    expect(introductionFor(person!, testConfig.people, undefined, undefined, undefined, undefined, false, true)).toMatch(/end that answer with a line “FOR MY PHONE:”/)
  })
  it('introduces the agent once, also when it is awake the next time', async () => {
    const { courier, outbox } = setup({ ok: true, name: 'Fix login' })
    await outbox.send(message({ to: [sleeper] }))
    await outbox.send(message({ id: 'b', to: [sleeper] }))
    expect(courier.mock.calls.map(([, text]) => text.includes('Alex W Admin'))).toEqual([true, false])
  })
})

describe('removing a message', () => {
  const shown = () => rows().filter((r) => !r.removedAt && !r.removes)
  const notices = () => rows().filter((r) => r.removes)
  const courier = vi.fn(async (_to: string, _text: string): Promise<SendOutcome> => ok)
  beforeEach(() => courier.mockClear())

  it('tells its receiver, in the same session, to ignore it or to finish what was started', async () => {
    const outbox = outboxWith(courier)
    await outbox.send(message({ text: '> Which colour?\n\nBlue' }))
    await outbox.withdraw('a:news-liaison')
    expect(shown()).toEqual([])
    expect(courier).toHaveBeenCalledTimes(2)
    const [to, text] = courier.mock.calls[1]!
    expect(to).toBe('ever-news-liaison')
    expect(text).toMatch(/removed[\s\S]*> > Which colour\?\n> \n> Blue[\s\S]*not started[\s\S]*ignore[\s\S]*already started[\s\S]*finish/)
    expect(notices()).toMatchObject([{ to: 'news-liaison', removes: 'a:news-liaison', state: 'sent' }])
  })
  it('removes every copy of a message to everyone', async () => {
    const outbox = outboxWith(courier)
    await outbox.send(message({ to: [worker, liaison], audience: 'all' }))
    await outbox.withdraw('a')
    expect(shown()).toEqual([])
    expect(courier.mock.calls.slice(2).map(([to]) => to)).toEqual(['Build widgets', 'ever-news-liaison'])
  })
  it('tells nobody about a message that was never sent, or a second time', async () => {
    const outbox = outboxWith(courier)
    store.addOutgoing({ id: 'f:news-liaison', at: '2026-01-02T10:00:00.000Z', to: 'news-liaison', text: 'x', urgent: false, answers: null, state: 'failed', reason: 'No', msgId: null })
    await outbox.withdraw('f:news-liaison')
    expect(shown()).toEqual([])
    expect(courier).not.toHaveBeenCalled()
    expect(() => outbox.withdraw('f:news-liaison')).toThrow(/no longer/)
  })
  it('waits until the message has been sent', () => {
    const outbox = outboxWith(() => new Promise(() => {}))
    void outbox.send(message())
    expect(() => outbox.withdraw('a:news-liaison')).toThrow(/still being sent/)
    expect(shown()).toHaveLength(1)
  })
  it('never tells another session, and keeps a note about it', async () => {
    const outbox = outboxWith(courier)
    await outbox.send(message({ to: [worker] }))
    states[1] = running('news-worker', 'Another')
    await outbox.withdraw('a:news-worker')
    expect(courier).toHaveBeenCalledTimes(1)
    expect(notices()).toMatchObject([{ state: 'failed', reason: expect.stringMatching(/session/) }])
    // Removing that note tells nobody about it.
    await outbox.withdraw(notices()[0]!.id)
    expect(courier).toHaveBeenCalledTimes(1)
    states[1] = running('news-worker', 'Build widgets', 'Same', 'Same')
  })
  it('works when the agent is not running', async () => {
    const outbox = outboxWith(courier)
    await outbox.send(message())
    states[0] = running('news-liaison')
    await outbox.withdraw('a:news-liaison')
    expect([shown(), notices()]).toEqual([[], []])
    states[0] = running('news-liaison', 'ever-news-liaison')
  })
})
