import { mkdtempSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createCollector } from '../../src/server/collector.ts'
import { buildServer } from '../../src/server/http.ts'
import { createOutbox } from '../../src/server/outbox.ts'
import { createSignal } from '../../src/server/signal.ts'
import type { SignalCli, SignalEvents } from '../../src/server/signalCli.ts'
import { openStore } from '../../src/server/store.ts'
import type { Conversation, PersonState, TowerState } from '../../src/shared/types.ts'
import { testConfig } from '../config.ts'

let app: ReturnType<typeof buildServer>, on: SignalEvents, courier: ReturnType<typeof vi.fn>
const call = (method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string, payload?: object) => app.inject({ method, url, payload, headers: { host: 'localhost:4317' } })
const state = async () => (await call('GET', '/api/state')).json<TowerState>()
const say = (message: string, timestamp = Date.now()) => on.onMessage({ envelope: { sourceUuid: 'phone', dataMessage: { timestamp, message } } })
const create = async (name: string, members: string[]) => call('POST', '/api/conversations', { name, members, updates: 'none' })

beforeEach(() => {
  const root = mkdtempSync(join(tmpdir(), 'tower-'))
  const config = { ...testConfig, claudeDir: join(root, '.claude'), dataDir: join(root, 'data') }
  mkdirSync(join(root, '.claude/projects'), { recursive: true })
  const store = openStore(':memory:', config)
  const collector = createCollector({ config, store, listAgents: async () => '[]' })
  const states = (): PersonState[] => [{ personId: 'news-liaison', status: 'idle', sessions: ['s'] }]
  courier = vi.fn(async () => ({ ok: true, msgId: 'm1', exact: true }))
  const outbox = createOutbox({ store, courier: courier as never, states, onChange: collector.outgoingChanged })
  const cli: SignalCli = { accounts: async () => ['+1'], start: (_a, events) => { on = events }, call: async () => ({ timestamp: 1 }), stop: async () => {} }
  const signal = createSignal({ cli, store, items: collector.items, states, send: outbox.send, newCode: () => '123456' })
  app = buildServer({ config, store, collector, outbox, signal })
})
afterEach(() => app.close())

describe('Signal in the server', () => {
  it('takes when messages go to the phone, and hears that the page is used', async () => {
    expect((await call('PUT', '/api/signal/timing', { when: 'always', minutes: 30 })).statusCode).toBe(204)
    expect((await state()).signal!.timing).toEqual({ when: 'always', minutes: 30, isOpen: true })
    for (const wrong of [{ when: 'sometimes', minutes: 10 }, { when: 'auto', minutes: 0 }, { when: 'auto', minutes: 61 }]) expect((await call('PUT', '/api/signal/timing', wrong)).statusCode).toBe(400)
    expect((await call('PUT', '/api/signal/timing', { when: 'auto', minutes: 30 })).statusCode).toBe(204)
    expect((await call('POST', '/api/signal/used')).statusCode).toBe(204)
    expect((await state()).signal!.timing!.isOpen).toBe(false)
  })
  it('is connected, joins one conversation at a time, and is disconnected', async () => {
    expect((await state()).signal).toEqual({ status: 'off', undelivered: 0, timing: { when: 'auto', minutes: 10, isOpen: false } })
    expect((await call('POST', '/api/signal/check')).statusCode).toBe(204)
    expect((await create('Early', ['signal'])).json()).toEqual({ message: 'Connect Signal first.' })
    expect((await state()).conversations.some((c) => c.name === 'Early')).toBe(false)
    expect((await call('POST', '/api/signal', {})).statusCode).toBe(204)
    expect((await state()).signal).toMatchObject({ status: 'pairing', code: '123456' })
    say('123456')
    expect((await state()).signal).toMatchObject({ status: 'on' })

    const first = (await create('Phone', ['signal'])).json<Conversation>()
    expect((await call('POST', '/api/signal/messages', { id: crypto.randomUUID(), chat: first.id, text: 'Hi' })).statusCode).toBe(202)
    expect((await state()).items).toMatchObject([{ text: 'Hi', chat: first.id }])
    expect((await call('POST', '/api/signal/messages', { id: crypto.randomUUID(), chat: first.id, text: ' ' })).statusCode).toBe(400)

    const second = (await create('Plans', ['signal', 'news-liaison'])).json<Conversation>()
    expect((await state()).conversations.find((c) => c.id === first.id)).toMatchObject({ closed: true })
    expect((await call('PATCH', `/api/conversations/${first.id}`, { closed: false })).json()).toEqual({ message: 'Signal is in “Plans” now. Create a new conversation to move it.' })
    say('Go on', 1_900_000_000_000)
    await vi.waitFor(() => expect(courier).toHaveBeenCalled())
    expect((await state()).items.find((i) => i.text === 'Go on')).toMatchObject({ from: { type: 'you' }, chat: second.id, outgoing: { viaSignal: true } })

    await call('PATCH', `/api/conversations/${second.id}`, { closed: true })
    expect((await call('PATCH', `/api/conversations/${second.id}`, { closed: false })).statusCode).toBe(200)
    expect((await call('POST', '/api/signal/again')).statusCode).toBe(202)
    expect((await call('DELETE', '/api/signal')).statusCode).toBe(204)
    expect((await call('POST', '/api/signal/again')).statusCode).toBe(409)
    // Its agents are still there without the phone.
    await call('PATCH', `/api/conversations/${second.id}`, { closed: true })
    expect((await call('PATCH', `/api/conversations/${second.id}`, { closed: false })).statusCode).toBe(200)
  })
})
