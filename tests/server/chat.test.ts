import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createJoiner } from '../../src/server/join.ts'
import { createOutbox } from '../../src/server/outbox.ts'
import { openStore } from '../../src/server/store.ts'
import type { Store } from '../../src/server/store.ts'
import { parseLine } from '../../src/server/transcript.ts'
import { testConfig } from '../config.ts'
import * as fx from '../fixtures.ts'

const at = (minute: number) => new Date(Date.UTC(2026, 0, 2, 10, minute)).toISOString()
const news = (min: number, sessionId = 'nw') => ({ sessionId, cwd: '/x/ever-news', at: at(min) })
let store: Store
let joiner: ReturnType<typeof createJoiner>
const feed = (...lines: string[]) => lines.flatMap((l) => parseLine(l).events).forEach((e) => joiner.apply(e))
const items = () => { joiner.flush(); return joiner.items() }
const write = (id: string, min: number, text: string, chat?: string, also: string | undefined = chat && 'Nora L News') => {
  store.addOutgoing({ id, at: at(min), to: 'news-worker', text, urgent: false, answers: null, state: 'sent', reason: null, msgId: id, ...(chat && { chat }), ...(also && { also }) })
  feed(fx.received(text, { ...news(min), msgId: id, name: 'EverTower' }))
}
beforeEach(() => {
  store = openStore(':memory:', testConfig)
  joiner = createJoiner(store)
})

describe('a chat', () => {
  it('has your messages and the replies to them, until you write to the agent elsewhere', () => {
    feed(fx.closing('Before.', news(0)))
    write('m1', 1, 'How far are you?', 'chat1')
    feed(fx.closing('Half done.', news(2)), fx.closing('All done.', news(3)))
    write('m2', 4, 'And the rest?')
    feed(fx.closing('The rest too.', news(5)))
    write('m3', 6, 'Thanks', 'chat1')
    feed(fx.userTurn('Now this', news(7)), fx.closing('On it.', news(8)))
    expect(items().map((i) => [i.text, i.chat])).toEqual([['Before.', undefined], ['How far are you?', 'chat1'], ['Half done.', 'chat1'], ['All done.', 'chat1'],
      ['And the rest?', undefined], ['The rest too.', undefined], ['Thanks', 'chat1'], ['On it.', undefined]])
  })
  it('tells an answer to what was typed in the session from all others', () => {
    write('m1', 1, 'How far are you?', 'chat1')
    feed(fx.closing('Half done.', news(2)), fx.userTurn('Go on', news(3)), fx.closing('Working.', news(9)), fx.closing('Done.', news(12)))
    write('m2', 13, 'Thanks')
    feed(fx.closing('Welcome.', news(14)))
    expect(items().filter((i) => i.kind === 'closing').map((i) => [i.text, i.typedAt])).toEqual([['Half done.', undefined], ['Working.', at(3)], ['Done.', at(3)], ['Welcome.', undefined]])
  })
  it('also has what an agent sends to EverTower', () => {
    write('m1', 1, 'How far are you?', 'chat1')
    feed(fx.sent('EverTower', 'Half done.', { ...news(2), id: 't1' }))
    expect(items().at(-1)).toMatchObject({ to: { type: 'you' }, chat: 'chat1' })
  })
  it('settles a question asked there once its agent has replied, and no other question', () => {
    const states = () => items().filter((i) => i.kind === 'closing').map((i) => i.forYou)
    feed(fx.closing('Which size?', news(0)))
    write('m1', 1, 'Nice work, both', 'chat1')
    expect(states()).toEqual(['open'])
    feed(fx.closing('Which colour?', news(2)))
    write('m2', 3, 'Blue', 'chat1')
    expect(states()).toEqual(['replaced', 'open'])
    feed(fx.closing('Blue it is.', news(4)))
    expect(states()).toEqual(['replaced', 'done', null])
  })
})

describe('sending to a chat', () => {
  const chat = { id: 'c1', name: 'Both', members: ['news-liaison', 'news-worker'], updates: 'none' as const }
  const send = async (to: string[], id = 'c1') => {
    const courier = vi.fn(async (_session: string, _text: string) => ({ ok: true as const, exact: true, msgId: null }))
    const states = () => to.map((personId) => ({ personId, status: 'idle' as const, sessions: [personId] }))
    await createOutbox({ store, courier, states, onChange: () => {} }).send({ id: 'x', to: to.map((personId) => ({ personId, session: personId })), text: 'Hi', urgent: false, answers: null, chat: id })
    return { texts: courier.mock.calls.map((c) => c[1]), rows: store.facts().outgoing }
  }
  beforeEach(() => store.saveConversation(chat))
  it('tells each agent who else got it', async () => {
    const { texts, rows } = await send(['news-liaison', 'news-worker'])
    expect(texts[0]).toMatch(/^TO YOU AND SAM W NEWS[^\n]*\nHi/)
    expect(texts[1]).toMatch(/^TO YOU AND NORA L NEWS[^\n]*\nHi/)
    expect(rows.map((r) => [r.chat, r.also])).toEqual([['c1', 'Sam W News'], ['c1', 'Nora L News']])
  })
  it('says nothing of the kind to a single agent', async () => {
    const { texts, rows } = await send(['news-worker'])
    expect(texts[0]).toMatch(/^Hi/)
    expect(rows[0]).toMatchObject({ chat: 'c1' })
    expect(rows[0]).not.toHaveProperty('also')
  })
  it('is an ordinary message when the chat is gone or an outsider gets it too', async () => {
    expect((await send(['news-worker'], 'gone')).rows[0]).not.toHaveProperty('chat')
    store = openStore(':memory:', testConfig)
    store.saveConversation(chat)
    expect((await send(['news-worker', 'admin-worker'])).rows[0]).not.toHaveProperty('chat')
  })
})
