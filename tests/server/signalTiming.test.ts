import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSignal } from '../../src/server/signal.ts'
import type { SignalCli, SignalEvents } from '../../src/server/signalCli.ts'
import { openStore } from '../../src/server/store.ts'
import type { Store } from '../../src/server/store.ts'
import type { Item } from '../../src/shared/types.ts'
import { testConfig } from '../config.ts'
import { closing } from '../items.ts'

const MINUTE = 60_000
const START = Date.parse('2026-01-02T12:00:00.000Z')
let store: Store, items: Item[], sent: string[], on: SignalEvents, signal: ReturnType<typeof createSignal>, count: number, send: (params: { message: string }) => Promise<unknown>

const flush = async () => { for (let i = 0; i < 40; i++) await Promise.resolve() }
const wait = (minutes: number) => vi.advanceTimersByTimeAsync(minutes * MINUTE)
const create = () => createSignal({
  cli: { accounts: async () => ['+1000'], start: (_a, events) => { on = events }, call: async (method, params) => (method === 'send' ? send(params as { message: string }) : {}), stop: async () => {} } satisfies SignalCli,
  store, items: () => items, states: () => [{ personId: 'news-worker', status: 'idle', sessions: ['s'] }], send: async () => {}, newCode: () => '123456',
})
const phone = async (message: string) => {
  await vi.advanceTimersByTimeAsync(5)
  on.onMessage({ envelope: { sourceUuid: 'phone', dataMessage: { timestamp: Date.now(), message } } })
  await flush()
}
const says = async (text: string, o: Partial<Item> = {}) => {
  await vi.advanceTimersByTimeAsync(5)
  const item = closing('news-worker', text, { id: `i${++count}`, chat: 'c1', at: new Date().toISOString(), ...o })
  items = [...items, item]
  signal.itemsChanged([item])
  await flush()
}
const heard = () => sent.splice(0).map((t) => t.replace(/^[^:]+: /, ''))
const isOpen = () => signal.state().timing!.isOpen
const restart = async () => { await signal.stop(); signal = create(); signal.start(); await flush() }

beforeEach(async () => {
  vi.useFakeTimers({ now: START })
  ;[items, sent, count] = [[], [], 0]
  send = async ({ message }) => { sent.push(message); return { timestamp: Date.now() } }
  store = openStore(':memory:', testConfig)
  signal = create()
  await signal.connect()
  await flush()
  await phone('123456')
  const chat = { id: 'c1', name: 'Plans', members: ['signal', 'news-worker'], updates: 'none' as const }
  signal.joins(chat)
  store.saveConversation(chat)
  signal.used()
  await flush()
  heard()
})
afterEach(async () => { await signal.stop(); vi.useRealTimers() })

describe('automatic', () => {
  it('is how it starts: after ten minutes away, and only until the page is used again', async () => {
    expect(signal.state().timing).toEqual({ when: 'auto', minutes: 10, isOpen: false })
    await says('While here')
    await wait(9)
    expect(isOpen()).toBe(false)
    await wait(1)
    expect(isOpen()).toBe(true)
    await says('While away')
    expect(heard()).toEqual(['While away'])
    signal.used()
    expect(isOpen()).toBe(false)
    await says('Back again')
    expect(heard()).toEqual([])
  })
  it('counts from the last use', async () => {
    await wait(8)
    signal.used()
    await wait(8)
    expect(isOpen()).toBe(false)
    await wait(2)
    expect(isOpen()).toBe(true)
  })
  it('sends the questions that are still open since the last use, and nothing else from before', async () => {
    await says('Question before', { forYou: 'open' })
    await wait(1)
    signal.used()
    await says('Shall I merge?', { forYou: 'open' })
    await says('Which colour?', { forYou: 'done' })
    await says('Finished.')
    await wait(10)
    expect(heard()).toEqual(['Shall I merge?'])
  })
  it('tells the page when it changes', async () => {
    const seen: (boolean | undefined)[] = []
    signal.subscribe((e) => { if (e.type === 'signal') seen.push(e.signal.timing?.isOpen) })
    await wait(10)
    signal.used()
    expect(seen).toEqual([true, false])
  })
  it('begins at once when the phone writes, and ends with the next use of the page', async () => {
    await phone('How far are you?')
    expect(isOpen()).toBe(true)
    await says('Half done')
    expect(heard()).toEqual(['Half done'])
    await wait(0.1)
    signal.used()
    await says('All done')
    expect(heard()).toEqual([])
  })
  it('takes another time', async () => {
    signal.setTiming({ when: 'auto', minutes: 5 })
    await wait(5)
    expect(isOpen()).toBe(true)
    signal.setTiming({ when: 'auto', minutes: 30 })
    expect(isOpen()).toBe(false)
    await wait(30)
    expect(isOpen()).toBe(true)
  })
  it('takes a change of the setting as use of the page', async () => {
    await phone('Hello')
    signal.setTiming({ when: 'auto', minutes: 10 })
    expect(isOpen()).toBe(false)
  })
  it('goes on after a restart, without what was said at the computer', async () => {
    await says('While here')
    await wait(10)
    await says('While away')
    expect(heard()).toEqual(['While away'])
    await restart()
    expect(isOpen()).toBe(true)
    await says('Later')
    expect(heard()).toEqual(['Later'])
  })
  it('leaves out what still waited when the page is used again, unless the user sends it again', async () => {
    await wait(10)
    send = async () => { throw new Error('offline') }
    await says('Lost')
    send = async ({ message }) => { sent.push(message); return { timestamp: Date.now() } }
    signal.used()
    expect(signal.state().undelivered).toBe(1)
    signal.again()
    await flush()
    expect(heard()).toEqual(['Lost'])
  })
})

it('always sends, also while the page is used', async () => {
  signal.setTiming({ when: 'always', minutes: 10 })
  signal.used()
  await says('Here')
  expect(heard()).toEqual(['Here'])
  await restart()
  expect(signal.state().timing).toEqual({ when: 'always', minutes: 10, isOpen: true })
})
it('never sends by itself, but answers the phone', async () => {
  signal.setTiming({ when: 'never', minutes: 10 })
  await wait(600)
  await says('Nobody hears this')
  expect(heard()).toEqual([])
  await phone('Hello?')
  await says('Yes')
  expect(heard()).toEqual(['Yes'])
})
it('drops what waits for a connection once the user is back', async () => {
  await wait(10)
  on.onEnd()
  await says('In the queue')
  signal.used()
  await wait(1)
  expect(signal.state().status).toBe('on')
  expect(heard()).toEqual([])
})
