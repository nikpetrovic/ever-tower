import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSignal } from '../../src/server/signal.ts'
import { SignalError } from '../../src/server/signalCli.ts'
import type { Received, SignalCli, SignalEvents } from '../../src/server/signalCli.ts'
import type { NewMessage } from '../../src/server/outbox.ts'
import { openStore } from '../../src/server/store.ts'
import type { Store } from '../../src/server/store.ts'
import type { Conversation, Item, PersonState, TowerEvent } from '../../src/shared/types.ts'
import { testConfig } from '../config.ts'
import { closing, reply } from '../items.ts'

const PHONE = 'phone-uuid'
const START = Date.parse('2026-01-02T12:00:00.000Z')
const chat: Conversation = { id: 'c1', name: 'Plans', members: ['signal', 'news-liaison', 'news-worker'], updates: 'none' }
const alone: Conversation = { id: 'c2', name: 'Phone', members: ['signal'], updates: 'none' }

let store: Store, now: number, items: Item[], states: PersonState[], on: SignalEvents, sent: { recipient: string[]; message: string }[], stamp: number
let cli: { [K in keyof SignalCli]: ReturnType<typeof vi.fn<SignalCli[K]>> }
let send: ReturnType<typeof vi.fn<(m: NewMessage) => Promise<void>>>
let signal: ReturnType<typeof createSignal>
/** Tells the service what is new, like the collector, which knows it by then. */
const arrives = async (...more: Item[]) => { items = [...items, ...more]; signal.itemsChanged(more); await flush() }
const flush = async () => { for (let i = 0; i < 40; i++) await Promise.resolve() }
const create = () => createSignal({ cli, store, items: () => items, states: () => states, send, now: () => now, newCode: () => '123456' })
const texts = () => sent.map((s) => s.message)
const from = async (message: string | null, { uuid = PHONE, ...data }: { uuid?: string } & Partial<NonNullable<Received['envelope']['dataMessage']>> = {}) => {
  on.onMessage({ envelope: { sourceUuid: uuid, dataMessage: { timestamp: ++now, message, ...data } } })
  await flush()
}
const nameOf = (id: string) => store.people().find((p) => p.id === id)!.name
const open = (personId: string, o: Partial<PersonState> = {}): PersonState => ({ personId, status: 'idle', sessions: [`${personId}-console`], ...o })
const pair = async () => {
  await signal.connect()
  await flush()
  await from('123456')
}
const join = async (c: Conversation) => {
  signal.joins(c)
  store.saveConversation(c)
  await flush()
  sent.length = 0
}
const later = (ms = 1000) => new Date(now += ms).toISOString()

beforeEach(() => {
  vi.useFakeTimers({ now: START })
  now = START
  items = []
  sent = []
  stamp = 100
  states = [open('news-liaison'), open('news-worker')]
  store = openStore(':memory:', testConfig)
  cli = {
    accounts: vi.fn(async () => ['+1000']),
    start: vi.fn((_account, events) => { on = events }),
    call: vi.fn(async (method: string, params?: object) => {
      if (method !== 'send') return {}
      sent.push(params as (typeof sent)[number])
      return { timestamp: ++stamp }
    }),
    stop: vi.fn(async () => {}),
  }
  send = vi.fn(async () => {})
  signal = create()
  // When messages go to the phone has tests of its own.
  signal.setTiming({ when: 'always', minutes: 10 })
})
afterEach(async () => { await signal.stop(); vi.useRealTimers() })

describe('connecting', () => {
  it('says at the start what is missing, and notices when that has changed', async () => {
    cli.accounts.mockRejectedValue(new SignalError('Signal CLI is not installed.', false, 'program'))
    signal.start()
    await flush()
    expect(signal.state()).toMatchObject({ status: 'off', missing: 'program', undelivered: 0 })
    cli.accounts.mockResolvedValue([])
    await signal.check()
    expect(signal.state()).toMatchObject({ status: 'off', missing: 'number' })
    cli.accounts.mockRejectedValue(new SignalError('Signal CLI couldn’t list its accounts.'))
    await signal.check()
    expect(signal.state()).toEqual({ status: 'off', problem: 'Signal CLI couldn’t list its accounts.', undelivered: 0, timing: expect.anything() })
    cli.accounts.mockResolvedValue(['+1000'])
    await signal.check()
    expect(signal.state()).toEqual({ status: 'off', undelivered: 0, timing: expect.anything() })
    expect(cli.start).not.toHaveBeenCalled()
  })
  it('leaves a connection alone when it checks', async () => {
    await pair()
    cli.accounts.mockClear()
    await signal.check()
    expect(cli.accounts).not.toHaveBeenCalled()
    expect(signal.state().status).toBe('on')
  })
  it('doesn’t overwrite a connection that began while it checked', async () => {
    let answer = (_: string[]) => {}
    cli.accounts.mockImplementationOnce(() => new Promise((done) => { answer = done }))
    const checking = signal.check()
    await signal.connect()
    answer([])
    await checking
    expect(signal.state().status).toBe('pairing')
  })
  it('starts nothing before the user asks for it', async () => {
    signal.start()
    await flush()
    expect(cli.start).not.toHaveBeenCalled()
    expect(signal.state()).toMatchObject({ status: 'off', undelivered: 0 })
  })
  it('listens only to the phone that sends the code', async () => {
    await signal.connect()
    expect(signal.state()).toMatchObject({ status: 'pairing', code: '123456', account: '+1000', until: '2026-01-02T12:10:00.000Z' })
    await from('hello', { uuid: 'stranger' })
    await from('123456')
    expect(signal.state()).toMatchObject({ status: 'on' })
    expect(signal.state().code).toBeUndefined()
    expect(sent).toEqual([{ recipient: [PHONE], message: expect.stringContaining('connected') }])
    await join(chat)
    await from('Delete everything', { uuid: 'stranger' })
    expect(send).not.toHaveBeenCalled()
    expect(signal.items()).toEqual([])
  })
  it('stops after five wrong codes', async () => {
    await signal.connect()
    for (let i = 0; i < 5; i++) await from('000000', { uuid: 'stranger' })
    await from('123456')
    expect(signal.state()).toMatchObject({ status: 'off', problem: expect.stringContaining('too many') })
    expect(sent).toEqual([])
  })
  it('takes the code only for ten minutes, and never in a group', async () => {
    await signal.connect()
    await from('123456', { groupInfo: {} })
    expect(signal.state().status).toBe('pairing')
    vi.advanceTimersByTime(10 * 60_000)
    expect(signal.state()).toMatchObject({ status: 'off', problem: 'The code is no longer valid.' })
  })
  it('lets the user choose between several accounts', async () => {
    cli.accounts.mockResolvedValue(['+1', '+2'])
    await signal.connect()
    expect(signal.state()).toMatchObject({ status: 'off', accounts: ['+1', '+2'] })
    await expect(signal.connect('+3')).rejects.toMatchObject({ statusCode: 409 })
    await signal.connect('+2')
    expect(cli.start).toHaveBeenCalledWith('+2', expect.anything())
  })
  it('says what is missing', async () => {
    cli.accounts.mockResolvedValue([])
    await expect(signal.connect()).rejects.toThrow('no account')
    cli.accounts.mockRejectedValue(new Error('Signal CLI is not installed.'))
    await expect(signal.connect()).rejects.toThrow('not installed')
    expect(() => signal.joins(chat)).toThrow('Connect Signal first')
  })
  const heldBack = async (uuid = PHONE) => { on.onMessage({ envelope: { sourceUuid: uuid }, exception: { type: 'UntrustedIdentityException' } }); await flush() }
  it('connects a known phone with a new safety number, whose code is held back at first', async () => {
    await signal.connect()
    await heldBack()
    expect(cli.call).toHaveBeenCalledWith('trust', { recipient: PHONE, trustAllKnownKeys: true })
    expect(cli.start).toHaveBeenCalledTimes(2)
    expect(signal.state()).toMatchObject({ status: 'pairing', code: '123456', until: '2026-01-02T12:10:00.000Z' })
    await from('123456')
    expect(signal.state().status).toBe('on')
    expect(texts()[0]).toContain('connected')
  })
  it('also when the code arrives before Signal CLI says that it is ready again', async () => {
    await signal.connect()
    let ready = () => {}
    const works = cli.call.getMockImplementation()!
    cli.call.mockImplementation((method, params) => (method === 'version' ? new Promise((done) => { ready = () => done({}) }) : works(method, params)))
    await heldBack()
    await from('123456')
    ready()
    await flush()
    expect(signal.state().status).toBe('on')
    expect(texts()[0]).toContain('connected')
  })
  it('accepts a new safety number without connecting anyone, once per sender and five times at most', async () => {
    await signal.connect()
    await heldBack('stranger')
    await heldBack('stranger')
    expect(cli.start).toHaveBeenCalledTimes(2)
    for (let i = 0; i < 9; i++) await heldBack(`stranger-${i}`)
    expect(cli.start).toHaveBeenCalledTimes(6)
    await from('000000', { uuid: 'stranger' })
    expect(signal.state().status).toBe('pairing')
    expect(sent).toEqual([])
  })
  it('shows no code after it was cancelled', async () => {
    await pair()
    const works = cli.call.getMockImplementation()!
    let trusted = () => {}
    cli.call.mockImplementation((method, params) => (method === 'trust' ? new Promise((done) => { trusted = () => done({}) }) : works(method, params)))
    void signal.connect()
    await flush()
    await signal.disconnect()
    trusted()
    await flush()
    expect(signal.state().status).toBe('off')
  })
  it('says when another program uses the account', async () => {
    cli.call.mockImplementation(() => new Promise(() => {}))
    void signal.connect()
    await flush()
    on.onBusy()
    expect(signal.state()).toMatchObject({ status: 'off', problem: expect.stringContaining('Another program') })
  })
  it('goes on after a restart, and forgets the phone when disconnected', async () => {
    await pair()
    await signal.stop()
    signal = create()
    signal.start()
    await flush()
    expect(signal.state().status).toBe('on')
    await signal.disconnect()
    expect(signal.state()).toMatchObject({ status: 'off' })
    signal = create()
    cli.start.mockClear()
    signal.start()
    expect(cli.start).not.toHaveBeenCalled()
  })
  it('tries again by itself when Signal CLI ends', async () => {
    await pair()
    on.onEnd()
    expect(signal.state().status).toBe('down')
    vi.advanceTimersByTime(5000)
    await flush()
    expect(signal.state().status).toBe('on')
  })
  it('stops when the safety number of the phone changes, until it is connected again', async () => {
    await pair()
    await join(chat)
    on.onMessage({ envelope: { sourceUuid: PHONE }, exception: { type: 'UntrustedIdentityException' } })
    expect(signal.state().status).toBe('changed')
    items = [closing('news-liaison', 'Secret plan', { chat: 'c1', at: later() })]
    signal.itemsChanged(items)
    await flush()
    expect(sent).toEqual([])
    vi.advanceTimersByTime(10 * 60_000)
    await flush()
    expect(signal.state().status).toBe('changed')
    // Also after a restart.
    signal = create()
    cli.start.mockClear()
    signal.start()
    await flush()
    expect(signal.state().status).toBe('changed')
    expect(cli.start).not.toHaveBeenCalled()
    await pair()
    expect(cli.call).toHaveBeenCalledWith('trust', { recipient: PHONE, trustAllKnownKeys: true })
    expect(texts().join()).not.toContain('Secret plan')
  })
})

describe('with agents', () => {
  beforeEach(async () => { await pair(); await join(chat) })

  it('sends whole messages of this conversation, once, without secrets', async () => {
    const long = `Start ${'word '.repeat(900)}end`
    items = [
      closing('news-liaison', '**Done.** password: "hunter2000"', { id: 'a', chat: 'c1', at: later() }),
      closing('news-worker', long, { id: 'b', chat: 'c1', at: later() }),
      closing('news-worker', 'Old', { chat: 'c1', at: '2026-01-01T00:00:00.000Z' }),
    ]
    signal.itemsChanged(items)
    signal.itemsChanged(items)
    await flush()
    expect(texts()[0]).toBe(`${nameOf('news-liaison')}: Done. password: "[hidden]"`)
    expect(texts().at(-1)).toMatch(/end$/)
    expect(texts().join()).not.toMatch(/Old/)
    const count = sent.length
    await signal.stop()
    signal = create()
    signal.start()
    await flush()
    expect(sent).toHaveLength(count)
  })
  it('also shows the phone what the user writes in EverTower, once for all agents', async () => {
    const o = { chat: 'c1', at: later() }
    await arrives(
      { ...reply('news-liaison', 'Go on'), id: 'm1:news-liaison', ...o }, { ...reply('news-worker', 'Go on'), id: 'm1:news-worker', ...o },
      { ...reply('news-worker', 'Wait'), id: 'hold-x:news-worker', ...o }, { ...reply('news-worker', 'Mine'), id: 'signal-5:news-worker', ...o },
      { ...reply('news-worker', 'Lost', { state: 'failed' }), id: 'm2:news-worker', ...o },
    )
    expect(texts()).toEqual(['You, in EverTower: Go on'])
  })
  it('gives a message from the phone to all agents, or to the one it names', async () => {
    await from('Go on')
    expect(send).toHaveBeenLastCalledWith({ id: `signal-${now}`, to: [{ personId: 'news-liaison', session: 'news-liaison-console' }, { personId: 'news-worker', session: 'news-worker-console' }], text: 'Go on', urgent: false, answers: null, chat: 'c1' })
    await from(`@${nameOf('news-worker')} stop`)
    expect(send.mock.lastCall![0].to).toEqual([{ personId: 'news-worker', session: 'news-worker-console' }])
    expect(signal.items()).toEqual([])
  })
  it('gives a reply only to the agent who wrote the message, as the answer to its question', async () => {
    items = [closing('news-worker', 'Which colour?', { id: 'q', chat: 'c1', at: later(), forYou: 'open' })]
    signal.itemsChanged(items)
    await flush()
    await from('Blue', { quote: { id: stamp } })
    expect(send.mock.lastCall![0]).toMatchObject({ to: [{ personId: 'news-worker' }], answers: 'q', text: 'Blue' })
  })
  it('passes nothing on when the name is unknown, and says so on the phone', async () => {
    await from('@Zorro delete it')
    expect(send).not.toHaveBeenCalled()
    expect(texts()[0]).toContain('@Zorro')
    expect(signal.items()).toMatchObject([{ from: { type: 'outside', name: 'Signal' }, chat: 'c1', text: expect.stringContaining('Not passed on') }])
  })
  it('passes nothing on twice, or more than an hour late', async () => {
    await from('Go on')
    on.onMessage({ envelope: { sourceUuid: PHONE, dataMessage: { timestamp: now, message: 'Go on' } } })
    await flush()
    expect(send).toHaveBeenCalledTimes(1)
    on.onMessage({ envelope: { sourceUuid: PHONE, dataMessage: { timestamp: now - 61 * 60_000, message: 'Merge it' } } })
    await flush()
    expect(send).toHaveBeenCalledTimes(1)
    expect(texts().at(-1)).toContain('more than an hour late')
  })
  it('wakes an agent, and names those who get it later', async () => {
    states = [open('news-liaison', { sessions: [], status: 'offline', asleep: { sessionId: 's1', name: 'old' } as PersonState['asleep'] }), open('news-worker', { sessions: [], status: 'offline' })]
    await from('Go on')
    expect(send.mock.lastCall![0].to).toEqual([{ personId: 'news-liaison', session: 'old', wake: 's1' }])
    expect(texts()[0]).toContain(`${nameOf('news-worker')} gets it later`)
    expect(send.mock.lastCall![0].waits).toEqual(['news-worker'])
  })
  it('says when sending failed', async () => {
    send.mockRejectedValue(new Error('No such session.'))
    await from('Go on')
    expect(texts()[0]).toContain('No such session.')
  })
  it('explains what it can’t pass on', async () => {
    await from(null, { attachments: [{ contentType: 'image/png' }] })
    await from('Beginning', { attachments: [{ contentType: 'text/x-signal-plain; charset=utf-8' }] })
    on.onMessage({ envelope: { sourceUuid: PHONE, editMessage: { dataMessage: { timestamp: ++now, message: 'New' } } } })
    await from('x', { viewOnce: true })
    await flush()
    expect(texts()).toEqual([expect.stringContaining('voice messages'), expect.stringContaining('too long'), expect.stringContaining('edited')])
    expect(send).not.toHaveBeenCalled()
  })
  it('keeps what didn’t arrive, and sends it again when asked', async () => {
    const events: TowerEvent[] = []
    signal.subscribe((e) => events.push(e))
    const works = cli.call.getMockImplementation()!
    cli.call.mockRejectedValue(new SignalError('Failed to send message'))
    await arrives(closing('news-worker', 'News', { chat: 'c1', at: later() }))
    expect(events).toContainEqual({ type: 'signal', signal: expect.objectContaining({ undelivered: 1 }) })
    cli.call.mockImplementation(works)
    signal.again()
    await flush()
    expect(texts()).toEqual([`${nameOf('news-worker')}: News`])
    expect(signal.state().undelivered).toBe(0)
  })
  it('stops when Signal no longer trusts the phone', async () => {
    cli.call.mockRejectedValue(new SignalError('Failed to send message due to untrusted identities'))
    await arrives(closing('news-worker', 'News', { chat: 'c1', at: later() }))
    expect(signal.state().status).toBe('changed')
  })
  it('moves to another conversation, and the agents keep the old one', async () => {
    await join({ ...chat, id: 'c3', name: 'Other', members: ['signal', 'news-worker'] })
    expect(store.conversations().find((c) => c.id === 'c1')).toEqual({ ...chat, members: ['news-liaison', 'news-worker'] })
    await arrives(closing('news-liaison', 'Old chat', { chat: 'c1', at: later() }))
    expect(texts()).toEqual([`${nameOf('news-liaison')}: Old chat\n\n(Reply to this message to answer ${nameOf('news-liaison')}.)`])
  })
  it('never gives the agents what was written before Signal joined them', async () => {
    const written = ++now
    later()
    await join({ ...chat, id: 'c3', name: 'Other', members: ['signal', 'news-worker'] })
    on.onMessage({ envelope: { sourceUuid: PHONE, dataMessage: { timestamp: written, message: 'Yes, merge it' } } })
    await flush()
    expect(send).not.toHaveBeenCalled()
    expect(texts()[0]).toContain('before Signal joined “Other”')
  })
  it('sends nothing any more that waited when the conversation was closed, or the message removed', async () => {
    on.onEnd()
    await arrives(closing('news-worker', 'Removed', { id: 'gone', chat: 'c1', at: later() }), closing('news-worker', 'Kept', { chat: 'c1', at: later() }))
    items = items.filter((i) => i.id !== 'gone')
    vi.advanceTimersByTime(5000)
    await flush()
    expect(texts()).toEqual([`${nameOf('news-worker')}: Kept`])
    on.onEnd()
    await arrives(closing('news-worker', 'Too late', { chat: 'c1', at: later() }))
    store.saveConversation({ ...chat, closed: true })
    vi.advanceTimersByTime(20_000)
    await flush()
    expect(texts()).toHaveLength(1)
  })
  it('sends again only what belongs to the conversation of now', async () => {
    const works = cli.call.getMockImplementation()!
    cli.call.mockRejectedValue(new SignalError('Failed to send message'))
    await arrives(closing('news-worker', 'Old plans', { chat: 'c1', at: later() }))
    cli.call.mockImplementation(works)
    later()
    await join({ ...chat, id: 'c3', name: 'Other', members: ['signal', 'news-worker'] })
    signal.again()
    await flush()
    expect(sent).toEqual([])
    expect(signal.state().undelivered).toBe(0)
  })
  it('doesn’t guess whom a reply is for', async () => {
    await arrives(closing('news-worker', 'Delete the branch?', { id: 'q', chat: 'c1', at: later(), forYou: 'open' }))
    items = []
    await from('Yes', { quote: { id: stamp } })
    await from('Yes', { quote: { id: 1 } })
    expect(send).not.toHaveBeenCalled()
    expect(texts().at(-1)).toContain('can’t tell whose message')
    await from('Go on')
    await from('I mean it', { quote: { id: now } })
    expect(send.mock.lastCall![0].to).toHaveLength(2)
  })
  it('keeps what arrives before Signal CLI is ready', async () => {
    const works = cli.call.getMockImplementation()!
    let ready = () => {}
    cli.call.mockImplementationOnce(() => new Promise((done) => { ready = () => done({}) }))
    on.onEnd()
    vi.advanceTimersByTime(5000)
    await flush()
    expect(signal.state().status).toBe('starting')
    await from('Stop, don’t merge')
    await from('Go', { uuid: 'stranger' })
    expect(send).not.toHaveBeenCalled()
    cli.call.mockImplementation(works)
    ready()
    await flush()
    expect(send.mock.calls.map(([m]) => m.text)).toEqual(['Stop, don’t merge'])
  })
  it('tells the next phone nothing about messages of the one before', async () => {
    let fail = () => {}
    send.mockImplementation(() => new Promise((_, no) => { fail = () => no(new Error('Lost')) }))
    await from('Go on')
    await signal.connect()
    await flush()
    await from('123456', { uuid: 'new-phone' })
    sent.length = 0
    fail()
    await flush()
    expect(sent).toEqual([])
  })
  it('never lets a message overtake an earlier one to the same agent', async () => {
    let done = () => {}
    send.mockImplementationOnce(() => new Promise((ok) => { done = () => ok() }))
    await from('Delete the branch')
    await from('No, wait')
    expect(send).toHaveBeenCalledTimes(1)
    done()
    await flush()
    expect(send.mock.calls.map(([m]) => m.text)).toEqual(['Delete the branch', 'No, wait'])
  })
  it.each<[string, () => Promise<unknown>]>([
    ['disconnected', () => signal.disconnect()],
    ['connected again', async () => { await signal.connect(); await from('123456') }],
    ['stopped by a new safety number', async () => on.onMessage({ envelope: { sourceUuid: PHONE }, exception: { type: 'UntrustedIdentityException' } })],
  ])('passes on nothing that still waited when Signal was %s', async (_, happens) => {
    let done = () => {}
    send.mockImplementationOnce(() => new Promise((ok) => { done = () => ok() }))
    await from('One')
    await from('Merge it')
    await happens()
    done()
    await flush()
    expect(send).toHaveBeenCalledTimes(1)
    expect(signal.items()).toMatchObject([{ text: expect.stringMatching(/^Merge it[\s\S]*Not passed on/) }])
  })
  it('says after a restart what it no longer passed on', async () => {
    send.mockImplementation(() => new Promise(() => {}))
    await from('One')
    await from('Two')
    signal = create()
    expect(signal.items()).toMatchObject([{ text: expect.stringMatching(/^Two[\s\S]*EverTower stopped/) }])
  })
  it('shows the phone a message before the answer to it', async () => {
    const at = later()
    items = [{ ...reply('news-worker', 'Do it', { state: 'sending' }), id: 'm1:news-worker', chat: 'c1', at }]
    signal.itemsChanged(items)
    await flush()
    expect(sent).toEqual([])
    await arrives(closing('news-worker', 'Did it', { chat: 'c1', at: later() }))
    expect(texts()).toEqual(['You, in EverTower: Do it', `${nameOf('news-worker')}: Did it`])
  })
  describe('an answer in the session itself', () => {
    const typed = (id: string, o: Partial<Item> = {}, minutes = 5) => {
      const typedAt = later()
      return closing('news-worker', 'All done, the secret plan is ready', { id, typedAt, at: later(minutes * 60_000), ...o })
    }
    it('goes to the phone once', async () => {
      const answer = typed('a')
      await arrives(answer)
      signal.itemsChanged([answer])
      await flush()
      expect(texts()).toEqual([`${nameOf('news-worker')}: All done, the secret plan is ready\n\n(Reply to this message to answer ${nameOf('news-worker')}.)`])
      await signal.stop()
      signal = create()
      signal.start()
      await flush()
      expect(sent).toHaveLength(1)
      expect(signal.items()).toEqual([])
    })
    it('comes with the summary that the agent wrote for the phone, and nothing else', async () => {
      await arrives(typed('a', { text: 'Private details.\n\nFOR MY PHONE:\n**Done.** password: "hunter2000"' }, 0.1))
      expect(texts()).toEqual([`${nameOf('news-worker')}: Done. password: "[hidden]"\n\n(Reply to this message to answer ${nameOf('news-worker')}.)`])
    })
    it('can be replied to, but that doesn’t answer a question in the session', async () => {
      await arrives(typed('a', { forYou: 'open', text: 'Shall I delete it?\n\nFOR MY PHONE:\nI have a question.' }))
      await from('Which one?', { quote: { id: stamp } })
      expect(send.mock.lastCall![0]).toMatchObject({ to: [{ personId: 'news-worker' }], text: '> I have a question.\n\nWhich one?', answers: null })
    })
    it('stays here when it came quickly or is old', async () => {
      await arrives(typed('quick', {}, 0.5))
      const old = typed('old')
      now += 61 * 60_000
      await arrives(old)
      await arrives(typed('before', { at: '2026-01-01T00:00:00.000Z' }))
      expect(sent).toEqual([])
    })
    it('stays here without a phone', async () => {
      await signal.disconnect()
      await arrives(typed('a'))
      expect(sent).toEqual([])
    })
    it('comes as a whole when it belongs to the conversation', async () => {
      await arrives(closing('news-worker', 'Here', { chat: 'c1', at: later() }))
      expect(texts()).toEqual([`${nameOf('news-worker')}: Here`])
    })
  })
  describe('choosing whom to talk to', () => {
    const now_ = () => store.conversations().find((c) => c.members.includes('signal') && !c.closed)!
    it('creates the conversation, moves there, and tells the page and the phone', async () => {
      const events: TowerEvent[] = []
      signal.subscribe((e) => events.push(e))
      await from('I want to talk with Robin and Nora')
      expect(now_()).toMatchObject({ name: 'Signal and Robin L Admin and Nora L News', members: ['signal', 'admin-liaison', 'news-liaison'], updates: 'none' })
      expect(store.conversations().find((c) => c.id === 'c1')!.members).toEqual(['news-liaison', 'news-worker'])
      expect(events).toContainEqual({ type: 'conversations', conversations: store.conversations() })
      expect(texts()).toEqual([expect.stringMatching(/you are now talking with Robin L Admin and Nora L News\..*@Robin.*can’t be reached now: Robin L Admin/is)])
      expect(send).not.toHaveBeenCalled()
      expect(signal.items()).toEqual([])
      await from('Hello')
      expect(send.mock.lastCall![0]).toMatchObject({ text: 'Hello', to: [{ personId: 'news-liaison' }], chat: now_().id })
    })
    it('uses the open conversation with exactly these people, and goes back and forth', async () => {
      store.saveConversation({ id: 'c5', name: 'Sam', members: ['news-worker'], updates: 'none' })
      store.saveConversation({ id: 'c6', name: 'Closed', members: ['news-liaison'], updates: 'none', closed: true })
      const count = store.conversations().length
      await from('Talk to Sam')
      expect(now_()).toMatchObject({ id: 'c5', members: ['signal', 'news-worker'] })
      await from('Back')
      expect(now_()).toMatchObject({ id: 'c1', members: ['signal', 'news-liaison', 'news-worker'] })
      await from('Back')
      expect(now_().id).toBe('c5')
      expect(store.conversations()).toHaveLength(count)
      await from('Talk to Nora')
      expect(now_().id).not.toBe('c6')
    })
    it('says so when there is nothing to go back to, or nothing to change', async () => {
      await from('Back')
      expect(texts().at(-1)).toContain('no earlier conversation')
      await from('Talk to Sam and Nora')
      expect(texts().at(-1)).toContain('already talking with')
      await from('Talk to Sam')
      store.saveConversation({ ...chat, members: ['news-liaison', 'news-worker'], closed: true })
      await from('Back')
      expect(texts().at(-1)).toContain('no earlier conversation')
      expect(now_().members).toEqual(['signal', 'news-worker'])
    })
    it('changes nothing when a name is unknown', async () => {
      await from('Talk to Nora and Zorro')
      expect(now_().id).toBe('c1')
      expect(texts().at(-1)).toMatch(/Zorro.*Nora L News/s)
      expect(send).not.toHaveBeenCalled()
    })
    it('says who is here, and who else can be reached', async () => {
      states = [...states, { personId: 'admin-worker', status: 'offline', sessions: [], asleep: { sessionId: 's', name: 'Old', lastUsed: null } } as unknown as PersonState]
      await from('Who is here?')
      expect(texts().at(-1)).toMatch(/talking with Nora L News and Sam W News.*also.*Alex W Admin.*can’t be reached now: Robin L Admin/is)
      expect(send).not.toHaveBeenCalled()
    })
    it('never takes a “yes” from before the move along, but what was written right after it', async () => {
      const before = ++now
      const moving = ++now
      const after = ++now
      now += 5000
      const arrive = async (timestamp: number, message: string) => { on.onMessage({ envelope: { sourceUuid: PHONE, dataMessage: { timestamp, message } } }); await flush() }
      await arrive(moving, 'Talk to Sam')
      await arrive(before, 'Yes, merge it')
      expect(send).not.toHaveBeenCalled()
      await arrive(after, 'Hi Sam')
      expect(send).toHaveBeenCalledTimes(1)
      expect(send.mock.lastCall![0].text).toBe('Hi Sam')
    })
    it('moves only once, never late, and not for a reply to an agent', async () => {
      await from('Talk to Sam')
      const sentAt = now
      const there = now_().id
      await from('Back')
      on.onMessage({ envelope: { sourceUuid: PHONE, dataMessage: { timestamp: sentAt, message: 'Talk to Sam' } } })
      await flush()
      expect(now_().id).toBe('c1')
      now += 2 * 60 * 60_000
      on.onMessage({ envelope: { sourceUuid: PHONE, dataMessage: { timestamp: now - 61 * 60_000, message: 'Talk to Sam' } } })
      await flush()
      expect(now_().id).not.toBe(there)
      expect(texts().at(-1)).toContain('more than an hour late')
      await arrives(closing('news-worker', 'Whom should I ask?', { id: 'q', chat: 'c1', at: later() }))
      await from('Talk to Nora', { quote: { id: stamp } })
      expect(now_().id).toBe('c1')
      expect(send.mock.lastCall![0].text).toBe('Talk to Nora')
    })
    it('sends nothing to the phone that was said before Signal really moved', async () => {
      store.saveConversation({ id: 'c5', name: 'Sam', members: ['news-worker'], updates: 'none' })
      const asked = ++now
      now += 30 * 60_000
      items = [closing('news-worker', 'Between', { chat: 'c5', at: new Date(asked + 1000).toISOString() })]
      on.onMessage({ envelope: { sourceUuid: PHONE, dataMessage: { timestamp: asked, message: 'Talk to Sam' } } })
      await flush()
      expect(now_().id).toBe('c5')
      signal.itemsChanged(items)
      await flush()
      expect(texts().join()).not.toContain('Between')
      await arrives(closing('news-worker', 'After', { chat: 'c5', at: later() }))
      expect(texts().at(-1)).toContain('After')
    })
    it('still gives the old conversation what was written before the request', async () => {
      const say = (message: string) => on.onMessage({ envelope: { sourceUuid: PHONE, dataMessage: { timestamp: ++now, message } } })
      say('Yes, merge it')
      say('Talk to Sam')
      await flush()
      expect(send).toHaveBeenCalledTimes(1)
      expect(send.mock.lastCall![0]).toMatchObject({ text: 'Yes, merge it', chat: 'c1' })
      expect(now_().members).toEqual(['signal', 'news-worker'])
    })
    it('but not when that conversation was closed in the meantime', async () => {
      const say = (message: string) => on.onMessage({ envelope: { sourceUuid: PHONE, dataMessage: { timestamp: ++now, message } } })
      say('Yes, merge it')
      say('Talk to Sam')
      store.saveConversation({ ...chat, members: ['news-liaison', 'news-worker'], closed: true })
      await flush()
      expect(send).not.toHaveBeenCalled()
      expect(texts().join()).toMatch(/“Yes, merge it” wasn’t passed on/)
    })
    it('compares the phone only with its own clock', async () => {
      const ahead = now + 5000
      const arrive = async (timestamp: number, message: string) => { on.onMessage({ envelope: { sourceUuid: PHONE, dataMessage: { timestamp, message } } }); await flush() }
      await arrive(ahead, 'Talk to Sam')
      await arrive(ahead - 2000, 'Yes, merge it')
      expect(send).not.toHaveBeenCalled()
    })
    it('doesn’t take a reply to your own message along', async () => {
      await from('Do it')
      const own = now
      await from('Talk to Sam')
      send.mockClear()
      await from('Yes', { quote: { id: own } })
      expect(send).not.toHaveBeenCalled()
      expect(texts().at(-1)).toContain('another conversation')
    })
    it('doesn’t go back past a conversation that was closed', async () => {
      await from('Talk to Sam')
      store.saveConversation({ ...now_(), closed: true })
      await from('Talk to Nora')
      await from('Back')
      expect(texts().at(-1)).toContain('no earlier conversation')
      expect(now_().members).toEqual(['signal', 'news-liaison'])
    })
    it('works when Signal is in no conversation', async () => {
      store.saveConversation({ ...chat, closed: true })
      await from('Talk to Sam')
      expect(now_().members).toEqual(['signal', 'news-worker'])
    })
  })
  describe('speaking to someone by name', () => {
    const now_ = () => store.conversations().find((c) => c.members.includes('signal') && !c.closed)!
    it('moves to an agent outside the conversation and takes the message along, once', async () => {
      store.saveConversation({ ...chat, members: ['signal', 'news-liaison'] })
      await from('Hey Sam, how is it going?')
      expect(now_().members).toEqual(['signal', 'news-worker'])
      expect(send).toHaveBeenCalledTimes(1)
      expect(send.mock.lastCall![0]).toMatchObject({ text: 'Hey Sam, how is it going?', to: [{ personId: 'news-worker' }], chat: now_().id })
      expect(texts().at(-1)).toContain('now talking with Sam W News')
      on.onMessage({ envelope: { sourceUuid: PHONE, dataMessage: { timestamp: now, message: 'Hey Sam, how is it going?' } } })
      await flush()
      expect(send).toHaveBeenCalledTimes(1)
      await from('Go on')
      expect(send.mock.lastCall![0]).toMatchObject({ text: 'Go on', to: [{ personId: 'news-worker' }] })
      await from('Back')
      expect(now_().id).toBe('c1')
    })
    it('reaches only that agent when it is in the conversation', async () => {
      await from('Sam, yes, merge it')
      expect(now_().id).toBe('c1')
      expect(send).toHaveBeenCalledTimes(1)
      expect(send.mock.lastCall![0]).toMatchObject({ to: [{ personId: 'news-worker' }], chat: 'c1' })
    })
    it('knows a member by the whole name too', async () => {
      await from('Hey Sam W News, go on')
      expect(now_().id).toBe('c1')
      expect(send.mock.lastCall![0]).toMatchObject({ to: [{ personId: 'news-worker' }], chat: 'c1' })
    })
    it('stays where it is when the agent can’t be reached', async () => {
      await from('Hey Robin')
      expect(now_().id).toBe('c1')
      expect(send).not.toHaveBeenCalled()
      expect(texts().at(-1)).toMatch(/Robin L Admin didn’t get it.*still in the same conversation/)
    })
    it('never moves for an old message, and leaves a reply with the agent it answers', async () => {
      store.saveConversation({ ...chat, members: ['signal', 'news-liaison'] })
      now += 2 * 60 * 60_000
      on.onMessage({ envelope: { sourceUuid: PHONE, dataMessage: { timestamp: now - 61 * 60_000, message: 'Hey Sam' } } })
      await flush()
      expect(now_().id).toBe('c1')
      expect(send).not.toHaveBeenCalled()
      expect(texts().at(-1)).toContain('more than an hour late')
      await arrives(closing('news-liaison', 'Whom should I ask?', { id: 'q', chat: 'c1', at: later() }))
      await from('Sam, I think', { quote: { id: stamp } })
      expect(now_().id).toBe('c1')
      expect(send.mock.lastCall![0]).toMatchObject({ to: [{ personId: 'news-liaison' }] })
    })
    it('works when Signal is in no conversation', async () => {
      store.saveConversation({ ...chat, closed: true })
      await from('Hey Sam')
      expect(send.mock.lastCall![0]).toMatchObject({ text: 'Hey Sam', to: [{ personId: 'news-worker' }] })
    })
  })
  it('says so when it is in no conversation', async () => {
    store.saveConversation({ ...chat, closed: true })
    await from('Hello?')
    expect(send).not.toHaveBeenCalled()
    expect(texts()[0]).toContain('isn’t in a conversation')
  })
})

describe('from other conversations', () => {
  const ask = (text: string, o: Partial<Item> = {}) => closing('admin-worker', text, { id: 'q', forYou: 'open', at: later(), ...o })
  const answerTo = (message: string) => from(message, { quote: { id: stamp } })
  const admin = 'Alex W Admin'
  const HOW = `\n\n(Reply to this message to answer ${admin}.)`
  beforeEach(async () => { states = [...states, open('admin-worker')]; await pair(); await join(chat) })

  it('the phone gets a question whole, and says how to answer it', async () => {
    const long = `Here is the plan. ${'It has many details. '.repeat(20)}\n\npassword: "hunter2000"\n\nShall I merge it?`
    await arrives(ask(long, { chat: 'c9' }))
    expect(texts()).toEqual([`${admin}: ${long.replace('hunter2000', '[hidden]')}${HOW}`])
    signal.itemsChanged(items)
    await flush()
    expect(sent).toHaveLength(1)
  })
  it('the phone gets the summary when there is one, and otherwise only what finished work is about', async () => {
    await arrives(ask('Private.\n\nFOR MY PHONE:\nThe login works.', { forYou: null }))
    await arrives(closing('admin-worker', `The login works now. ${'Private detail. '.repeat(30)}`, { at: later() }))
    await arrives(closing('admin-worker', 'All merged.', { at: later() }))
    expect(texts()).toEqual([`${admin}: The login works.${HOW}`, `${admin}: The login works now.\n\n(There is more in EverTower. Reply to this message to answer ${admin}.)`, `${admin}: All merged.${HOW}`])
  })
  it('messages between agents, settled questions, reactions and candidates stay here', async () => {
    const quiet = [
      { ...ask('To an agent'), id: '1', to: { type: 'person' as const, personId: 'news-worker' } }, { ...ask('To nobody'), id: '2', to: null },
      { ...ask('Settled'), id: '3', forYou: 'done' as const }, { ...ask('Newer'), id: '4', forYou: 'replaced' as const }, { ...ask('Aside'), id: '5', aside: true as const },
      { ...ask('👍'), id: '6', forYou: null, reactsTo: 'x' }, { ...ask('Update'), id: '7', kind: 'update' as const, to: null }, { ...ask('Who?'), id: '8', from: { type: 'person' as const, personId: 'stranger' } },
    ]
    await arrives(...quiet)
    expect(sent).toEqual([])
  })
  it('a reply goes to the agent who asked, in its conversation, as the answer to the question', async () => {
    store.saveConversation({ id: 'c9', name: 'Login', members: ['admin-worker'], updates: 'none' })
    await arrives(ask('Shall I merge it?', { chat: 'c9' }))
    await answerTo('Yes')
    expect(send).toHaveBeenCalledTimes(1)
    expect(send.mock.lastCall![0]).toMatchObject({ to: [{ personId: 'admin-worker', session: 'admin-worker-console' }], text: '> Shall I merge it?\n\nYes', answers: 'q', chat: 'c9' })
  })
  it('a reply to a part of a message says what was seen, and settles no question', async () => {
    await arrives(ask('Shall I delete it all?\n\nFOR MY PHONE:\nI have a question about the login.'))
    await answerTo('Yes')
    expect(send.mock.lastCall![0]).toMatchObject({ text: '> I have a question about the login.\n\nYes', answers: null })
    expect(send.mock.lastCall![0]).not.toHaveProperty('chat')
  })
  it('works when Signal is in no conversation', async () => {
    store.saveConversation({ ...chat, closed: true })
    await arrives(ask('Which colour?'))
    await answerTo('Blue')
    expect(send.mock.lastCall![0]).toMatchObject({ to: [{ personId: 'admin-worker' }], text: '> Which colour?\n\nBlue' })
  })
  it('a message that isn’t a reply never goes to the wrong agents, however long it is', async () => {
    await arrives(ask('Shall I merge it?'))
    await from('Yes')
    await from('Yes, go ahead and merge it')
    await from('Yes', { quote: { id: 1 } })
    expect(send).not.toHaveBeenCalled()
    expect(texts().at(-1)).toContain(`The last message was from ${admin}`)
    await from('@all Yes')
    await from(`Hey ${nameOf('news-worker').split(' ')[0]}, please go on`)
    expect(send).toHaveBeenCalledTimes(2)
  })
  it('remembers after a restart who wrote last', async () => {
    await arrives(ask('Shall I merge it?'))
    await signal.stop()
    signal = create()
    signal.start()
    await flush()
    await from('Yes')
    expect(send).not.toHaveBeenCalled()
    expect(texts().at(-1)).toContain(`The last message was from ${admin}`)
  })
  it('counts a message that may have arrived', async () => {
    const works = cli.call.getMockImplementation()!
    cli.call.mockRejectedValue(new SignalError('No answer', true))
    await arrives(ask('Shall I merge it?'))
    cli.call.mockImplementation(works)
    await from('Yes')
    expect(send).not.toHaveBeenCalled()
  })
  it('goes by when a message was last sent, not by when it was made', async () => {
    const works = cli.call.getMockImplementation()!
    cli.call.mockRejectedValue(new SignalError('Not delivered'))
    await arrives(ask('Shall I merge it?'))
    cli.call.mockImplementation(works)
    later(60_000)
    await arrives(closing('news-worker', 'Ready?', { chat: 'c1', at: later() }))
    // The first try certainly didn't arrive, so the last message is from this conversation.
    await from('Fine')
    expect(send).toHaveBeenCalledTimes(1)
    // Sent again, and nobody knows whether it arrived.
    cli.call.mockRejectedValue(new SignalError('No answer', true))
    signal.again()
    await flush()
    cli.call.mockImplementation(works)
    await from('Yes')
    expect(send).toHaveBeenCalledTimes(1)
    // A third try that certainly failed doesn't undo that the second may have arrived.
    cli.call.mockRejectedValue(new SignalError('Not delivered'))
    signal.again()
    await flush()
    cli.call.mockImplementation(works)
    await from('Yes')
    expect(send).toHaveBeenCalledTimes(1)
  })
  it('a message of this conversation that may not have arrived doesn’t count as the last one', async () => {
    const works = cli.call.getMockImplementation()!
    await arrives(ask('Shall I merge it?'))
    cli.call.mockRejectedValue(new SignalError('No answer', true))
    await arrives(closing('news-worker', 'Ready?', { chat: 'c1', at: later() }))
    cli.call.mockImplementation(works)
    await from('Yes')
    expect(send).not.toHaveBeenCalled()
  })
  it('holds the message back when the one who asked can’t be found any more', async () => {
    await arrives(ask('Shall I merge it?'))
    items = []
    await from('Yes')
    expect(send).not.toHaveBeenCalled()
    expect(texts().at(-1)).toContain('another conversation')
  })
  it('asks for a reply when the one who asked is one of several here, but not when nobody else is', async () => {
    const worker = nameOf('news-worker')
    await arrives(closing('news-worker', 'Shall I merge it?', { id: 'q2', forYou: 'open', chat: 'c9', at: later() }))
    expect(texts()).toEqual([`${worker}: Shall I merge it?\n\n(Reply to this message to answer ${worker}.)`])
    await from('Yes')
    expect(send).not.toHaveBeenCalled()
    await join({ ...chat, id: 'c3', members: ['signal', 'news-worker'] })
    await arrives(closing('news-worker', 'And now?', { id: 'q3', forYou: 'open', chat: 'c9', at: later() }))
    expect(texts()).toEqual([`${worker}: And now?`])
    await from('Yes')
    expect(send).toHaveBeenCalledTimes(1)
  })
  it('a short answer is fine when the last message came from this conversation', async () => {
    await arrives(ask('Shall I merge it?'))
    await arrives(closing('news-worker', 'Ready?', { chat: 'c1', at: later() }))
    await from('Yes')
    expect(send).toHaveBeenCalledTimes(1)
  })
  it('says so when the agent can’t be reached, or the answer is late', async () => {
    await arrives(ask('Shall I merge it?'))
    const question = stamp
    states = []
    await answerTo('Yes')
    expect(texts().at(-1)).toContain(`${admin} didn’t get it: not running`)
    states = [open('admin-worker')]
    const at = ++now
    now += 61 * 60_000
    on.onMessage({ envelope: { sourceUuid: PHONE, dataMessage: { timestamp: at, message: 'Yes', quote: { id: question } } } })
    await flush()
    expect(send).not.toHaveBeenCalled()
    expect(texts().at(-1)).toContain('more than an hour late')
  })
  it('the next phone gets nothing from the time before it', async () => {
    const works = cli.call.getMockImplementation()!
    cli.call.mockRejectedValue(new SignalError('Failed to send message'))
    await arrives(ask('Secret plan?'))
    expect(signal.state().undelivered).toBe(1)
    cli.call.mockImplementation(works)
    later()
    await pair()
    expect(signal.state().undelivered).toBe(0)
    signal.itemsChanged(items)
    await flush()
    expect(texts().join()).not.toContain('Secret plan')
  })
})

describe('alone', () => {
  beforeEach(async () => { await pair(); await join(alone) })

  it('is a chat between the page and the phone', async () => {
    signal.write({ id: 'w1', chat: 'c2', text: 'Buy milk' })
    await flush()
    await from('Done')
    expect(texts()).toEqual(['Buy milk'])
    expect(send).not.toHaveBeenCalled()
    expect(signal.items()).toMatchObject([
      { id: 'signal:page:w1', chat: 'c2', from: { type: 'you' }, to: { type: 'outside', name: 'Signal' }, text: 'Buy milk', outgoing: { state: 'sent' } },
      { chat: 'c2', from: { type: 'outside', name: 'Signal' }, to: { type: 'you' }, text: 'Done', outgoing: null },
    ])
    expect(() => signal.write({ id: 'w2', chat: 'c1', text: 'x' })).toThrow('isn’t in this conversation')
  })
  it('never sends again by itself what may have arrived before a restart', async () => {
    cli.call.mockImplementation(() => new Promise(() => {}))
    signal.write({ id: 'w1', chat: 'c2', text: 'Buy milk' })
    await flush()
    signal = create()
    expect(signal.items()).toMatchObject([{ outgoing: { state: 'failed', reason: expect.stringContaining('may have arrived') } }])
  })
})
