import { beforeEach, expect, it, vi } from 'vitest'
import { createBriefing, PATIENCE_MS } from '../../src/server/briefing.ts'
import type { NewMessage } from '../../src/server/outbox.ts'
import { openStore } from '../../src/server/store.ts'
import type { Store } from '../../src/server/store.ts'
import { briefersOf } from '../../src/shared/briefing.ts'
import type { Item, Person, PersonState } from '../../src/shared/types.ts'
import { testConfig } from '../config.ts'

const [ALEX, NORA, SAM] = ['admin-worker', 'news-liaison', 'news-worker'] as const
const HENRY: Person = { id: 'henry', repo: 'coordination', role: 'coordinator', name: 'Henry', photo: '/faces/max.jpg', covers: ['ever-news'] }
let store: Store, now: number, there: string[], items: Item[], fails: string[], muted: string[]
const states = (): PersonState[] => there.map((id) => ({ personId: id, status: 'idle', sessions: [id], consoles: [{ name: id, sessionId: id, status: 'idle', attachId: null }] }))
const at = () => new Date(now).toISOString()
const send = vi.fn(async ({ id, to, text, chat }: NewMessage) => { for (const r of to) store.addOutgoing({ id: `${id}:${r.personId}`, at: at(), to: r.personId, text, urgent: false, answers: null, ...(chat && { chat }), state: fails.includes(r.personId) ? 'failed' : 'sent', reason: null, msgId: null }) })
const make = () => createBriefing({ store, items: () => items, states, send, canWrite: (id) => !muted.includes(id), now: () => now })
let briefing: ReturnType<typeof make>
const look = async () => { briefing.look(); await new Promise((done) => setTimeout(done, 5)) }
const told = () => send.mock.calls.map(([m]) => m.to[0]!.personId)
const last = () => send.mock.calls.at(-1)![0]
const briefs = (from: string) => { now += 1000; items = [...items, { id: `b-${from}`, kind: 'cross', via: 'message', at: at(), dateOnly: false, from: { type: 'person', personId: from }, to: { type: 'person', personId: 'henry' }, text: 'Half done.', summary: null, delivery: 'confirmed', edited: false, forYou: null, outgoing: null }] }

beforeEach(() => {
  store = openStore(':memory:', { ...testConfig, people: [...testConfig.people, HENRY], repos: [...testConfig.repos, { name: 'coordination', path: '/x/c' }] })
  store.setCovers('henry', ['ever-news'])
  store.saveConversation({ id: 'c1', name: 'Henry', members: ['henry'], updates: 'none' })
  now = Date.parse('2026-12-31T10:00:00Z')
  there = ['henry', SAM, NORA, ALEX]; items = []; fails = []; muted = []
  send.mockClear()
  briefing = make()
})

it('asks only the worker and the liaison of its projects', () => {
  const people = [...testConfig.people, HENRY, { ...HENRY, id: 'a', repo: 'ever-news', role: 'security auditor' }, { ...HENRY, id: 'f', repo: 'ever-news', role: 'worker', former: { by: SAM, at: '' } }] as Person[]
  expect(briefersOf(HENRY, people).map((p) => p.id)).toEqual([NORA, SAM])
  expect(briefersOf({ ...HENRY, role: 'researcher' }, people)).toEqual([])
})
it('asks each of them once, and asks for one summary in the chat when all have answered', async () => {
  expect(briefing.begin('henry', [SAM, NORA, ALEX])).toMatch(/Nora L News and Sam W News will brief you/)
  await look()
  await look()
  expect(told()).toEqual([NORA, SAM])
  expect(last().text).toMatch(/Henry is new here, as the coordinator for ever-news[\s\S]*Don’t start or change any work/)
  briefs(SAM)
  await look()
  expect(told()).toHaveLength(2)
  briefs(NORA)
  await look()
  await look()
  expect(told()).toEqual([NORA, SAM, 'henry'])
  expect(last()).toMatchObject({ chat: 'c1', text: expect.stringMatching(/^Nora L News and Sam W News have briefed you\.\n[\s\S]*short summary/) })
})
it('doesn’t wait for someone who isn’t running, and asks them when they are back', async () => {
  there = ['henry', SAM]
  expect(briefing.begin('henry', [SAM, NORA])).toMatch(/Sam W News will brief you.*Nora L News can’t be reached/)
  await look()
  briefs(SAM)
  await look()
  expect(told()).toEqual([SAM, 'henry'])
  expect(last().text).toContain('Still missing: Nora L News')
  there = ['henry', SAM, NORA]
  await look()
  briefs(NORA)
  await look()
  expect(told()).toEqual([SAM, 'henry', NORA])
})
it('asks nobody who couldn’t pass it on, and goes on without an answer after a while', async () => {
  muted = [NORA]
  briefing.begin('henry', [SAM, NORA])
  await look()
  expect(told()).toEqual([SAM])
  muted = []
  await look()
  briefs(SAM)
  await look()
  expect(told()).toEqual([SAM, NORA])
  now += PATIENCE_MS
  await look()
  expect(told()).toEqual([SAM, NORA, 'henry'])
})
it('tries again when it didn’t arrive, but never twice after a restart', async () => {
  fails = [SAM]
  briefing.begin('henry', [SAM])
  await look(); await look()
  expect(told()).toEqual([SAM])
  now += 61_000; fails = []
  await look()
  briefing = make()
  await look()
  expect(told()).toEqual([SAM, SAM])
  fails = ['henry']; briefs(SAM)
  await look()
  now += 61_000; fails = []
  await look(); await look()
  expect(told()).toEqual([SAM, SAM, 'henry', 'henry'])
})
it('does nothing when nobody was chosen, and for nobody else', async () => {
  expect(briefing.begin('henry', [])).toBeNull()
  expect(briefing.begin(SAM, [NORA])).toBeNull()
  expect(briefing.begin('nobody', [NORA])).toBeNull()
  await look()
  expect(send).not.toHaveBeenCalled()
})
