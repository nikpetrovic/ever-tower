import { beforeEach, expect, it, vi } from 'vitest'
import { COORDINATOR } from '../../src/shared/roles.ts'
import { createQueue, tasksFor } from '../../src/server/queue.ts'
import { openStore } from '../../src/server/store.ts'
import type { Store } from '../../src/server/store.ts'
import type { Task } from '../../src/shared/tasks.ts'
import type { Item, PersonState, Status } from '../../src/shared/types.ts'
import { testConfig } from '../config.ts'

const SAM = 'news-worker'
const BLOCK = '```task\nproject: Ever-News\ntitle: Export\ngoal: All orders\n```'
let store: Store, items: Item[], states: PersonState[], minute: number
const send = vi.fn((_: { id: string; text: string; to: unknown[] }) => Promise.resolve())
const at = (m: number) => new Date(Date.UTC(2026, 11, 30, 12, m)).toISOString()
const said = (personId: string, m: number, text: string, o: Partial<Item> = {}): Item => ({ id: `${personId}-${m}`, kind: 'closing', via: 'closing', at: at(m), dateOnly: false, from: { type: 'person', personId }, to: { type: 'you' }, text, summary: null, delivery: null, edited: false, forYou: null, outgoing: null, ...o })
const task = (id: string, o: Partial<Task> = {}): Task => ({ id, repo: 'ever-news', title: id, goal: 'G', notIncluded: '', doneWhen: '', status: 'waiting', position: 1, at: at(0), author: null, workflow: null, startedAt: null, endedAt: null, report: null, ...o })
const sam = (status: Status, sessions = ['sam']) => { states = [{ personId: SAM, status, sessions }] }
const queue = () => createQueue({ store, items: () => items, states: () => states, send, now: () => new Date(at(minute)), personOf: (session) => session === 'sam' ? SAM : null })
const status = () => Object.fromEntries(store.tasks().map((t) => [t.id, t.status]))

beforeEach(() => {
  store = openStore(':memory:', testConfig)
  items = []
  minute = 10
  sam('idle')
  send.mockClear()
  send.mockImplementation(() => Promise.resolve())
  store.saveAdded({ id: 'cora', path: '/tower', agent: 'tower-coordinator', tool: 'claude', repo: 'ever-news', role: COORDINATOR, name: 'Cora', photo: '/x.jpg', sessions: [] })
})

it('saves what a coordinator writes as a draft, once, and gives it to nobody', () => {
  const q = queue()
  q.look([said('cora', 1, BLOCK)])
  q.look([said('cora', 1, BLOCK)])
  expect(store.tasks()).toMatchObject([{ repo: 'ever-news', title: 'Export', status: 'draft', author: 'cora' }])
  expect(send).not.toHaveBeenCalled()
  store.deleteTask(store.tasks()[0]!.id)
  q.look([said('cora', 1, BLOCK)])
  expect(store.tasks()).toEqual([])
})
it('takes tasks from nobody else', () => {
  queue().look([said(SAM, 1, BLOCK)])
  expect(store.tasks()).toEqual([])
})
it('takes a request from the worker of a connected project, only for that one, and only since then', () => {
  const ADMIN = BLOCK.replace('Ever-News', 'ever-admin')
  store.saveGroup({ id: 'g', name: 'API', projects: ['ever-news', 'ever-admin'], at: at(5) })
  const q = queue()
  q.look([said(SAM, 4, ADMIN), said(SAM, 6, BLOCK), said('news-liaison', 7, ADMIN)])
  expect(store.tasks()).toEqual([])
  q.look([said(SAM, 8, ADMIN)])
  expect(store.tasks()).toMatchObject([{ repo: 'ever-admin', status: 'draft', author: SAM }])
  expect(send).not.toHaveBeenCalled()
})
it('gives a free worker one task at a time, in their order', () => {
  store.addTask(task('second', { position: 2 }))
  store.addTask(task('first'))
  const q = queue()
  q.look()
  q.look()
  expect(status()).toEqual({ first: 'working', second: 'waiting' })
  expect(send).toHaveBeenCalledTimes(1)
  expect(send.mock.calls[0]![0].text).toContain('Task: first')
})
it.each([
  ['busy', () => sam('working'), /still busy/],
  ['not running', () => sam('offline', []), /isn’t running/],
  ['in two sessions', () => sam('idle', ['a', 'b']), /several open sessions/],
  ['asking the user', () => { items = [said(SAM, 1, 'Shall I?', { forYou: 'open' })] }, /waiting for an answer/],
])('waits while the worker is %s', (_, prepare, reason) => {
  prepare()
  store.addTask(task('first'))
  const q = queue()
  q.look()
  expect([status(), send.mock.calls.length]).toEqual([{ first: 'waiting' }, 0])
  expect(q.holdUp({ repo: 'ever-news' })?.text).toMatch(reason)
})
it('is done only when the worker says so, and then gives the next', () => {
  store.addTask(task('first'))
  store.addTask(task('second', { position: 2 }))
  const q = queue()
  q.look()
  items = [said(SAM, 11, 'May I merge?', { forYou: 'open' })]
  q.look()
  expect(status()).toEqual({ first: 'needsYou', second: 'waiting' })
  items = [said(SAM, 11, 'May I merge?', { forYou: 'done' }), said(SAM, 12, 'Merged.\n\nTASK DONE')]
  minute = 13
  q.look()
  expect(status()).toEqual({ first: 'done', second: 'working' })
  expect(store.tasks()[0]).toMatchObject({ report: 'Merged.', endedAt: at(12) })
})
const answer = (m: number, o: Partial<Item['outgoing'] & object> = {}): Item => ({ ...said(SAM, m, 'Yes'), id: `answer-${m}`, kind: 'within', via: 'reply', from: { type: 'you' }, to: { type: 'person', personId: SAM }, outgoing: { state: 'sent', reason: null, urgent: false, answers: `${SAM}-11`, ...o } })
it('goes on once the user has answered, also when the question itself stays open', () => {
  store.addTask(task('first'))
  const q = queue()
  q.look()
  const asked = said(SAM, 11, 'May I merge?', { forYou: 'open' })
  q.look([asked, answer(12, { state: 'failed' })])
  items = [asked, answer(12, { state: 'failed' })]
  q.look()
  expect(store.tasks()[0]).toMatchObject({ status: 'needsYou', report: 'May I merge?' })
  items = [asked, answer(13)]
  q.look()
  expect(store.tasks()[0]).toMatchObject({ status: 'working', report: null })
  items = [...items, said(SAM, 14, 'And delete the branch?', { forYou: 'open' })]
  q.look()
  expect(store.tasks()[0]).toMatchObject({ status: 'needsYou', report: 'And delete the branch?' })
})
it('still needs the user when something else was said after the question', () => {
  store.addTask(task('first'))
  const q = queue()
  q.look()
  items = [said(SAM, 11, 'May I merge?', { forYou: 'open' }), said(SAM, 12, 'The review is still running.')]
  q.look()
  expect(store.tasks()[0]).toMatchObject({ status: 'needsYou', report: 'May I merge?' })
})
it('holds the queue until an answer has been acted on, but no longer waits for the user', () => {
  items = [said(SAM, 11, 'May I merge?', { forYou: 'open' }), answer(12)]
  store.addTask(task('first'))
  const q = queue()
  q.look()
  expect([status(), q.holdUp({ repo: 'ever-news' })]).toMatchObject([{ first: 'waiting' }, { kind: 'asking', isAnswered: true }])
})
it('pauses when a turn ends without that line or a question, and goes on when the worker does', () => {
  store.addTask(task('first'))
  const q = queue()
  q.look()
  items = [said(SAM, 11, 'The tests are still running.')]
  q.look()
  expect(store.tasks()[0]).toMatchObject({ status: 'working', report: 'The tests are still running.' })
  sam('working')
  q.look()
  expect(store.tasks()[0]).toMatchObject({ status: 'working', report: null })
})
it('says when a task couldn’t be given', async () => {
  send.mockImplementation(() => Promise.reject(new Error('No connection.')))
  store.addTask(task('first'))
  queue().look()
  await vi.waitFor(() => expect(store.tasks()[0]).toMatchObject({ status: 'needsYou', report: expect.stringContaining('No connection.') }))
})
it('knows how far a task is from what its worker ticks, and nothing of anyone else', () => {
  store.addTask(task('a'))
  const q = queue()
  q.look()
  expect(send.mock.calls[0]![0].text).toContain('```steps')
  expect(q.state().progress).toEqual({})
  const wrote = (session: string, m: number, marks: string) => store.addSteps({ recordId: `${session}${m}`, sessionId: session, at: at(m), steps: [...marks].map((c, i) => ({ text: `Step ${i + 1}`, mark: c === 'x' ? 'done' : c === '>' ? 'now' : 'open' })) })
  wrote('sam', 9, 'xxxx')
  wrote('sam', 11, '> ')
  wrote('nora', 12, 'xx')
  wrote('sam', 13, 'x> ')
  expect(q.state().progress).toMatchObject({ a: { at: at(13), added: 1, steps: [{ mark: 'done' }, { mark: 'now' }, { mark: 'open' }] } })
  const text = tasksFor(store, { ...store.people().find((p) => p.id === 'cora')!, covers: ['ever-news'] }, () => SAM)
  expect(text).toContain('1 of 3 steps done, now at “Step 2”')
  items = [said(SAM, 20, 'All good.\n\n```steps\n[x] Step 1\n```\n\nTASK DONE')]
  q.look()
  wrote('sam', 25, ' ')
  expect(store.tasks()[0]).toMatchObject({ status: 'done', report: 'All good.' })
  expect(q.state().progress!.a!.at).toBe(at(13))
})

it('names the questions that hold a queue, oldest first, and goes on once they are gone', () => {
  items = [said(SAM, 3, 'And this?', { forYou: 'open' }), said(SAM, 1, 'Shall I?', { forYou: 'open' }), said('news-liaison', 2, 'And mine?', { forYou: 'open' })]
  store.addTask(task('first'))
  const q = queue()
  q.look()
  expect(q.state().holdUps['ever-news']).toMatchObject({ kind: 'asking', personId: SAM, questions: [`${SAM}-1`, `${SAM}-3`] })
  items = items.map((i) => (i.from.type === 'person' && i.from.personId === SAM ? { ...i, forYou: null } : i))
  q.look()
  expect(status()).toEqual({ first: 'working' })
})
it('names every reason at once', () => {
  sam('idle', ['a', 'b'])
  items = [said(SAM, 1, 'Shall I?', { forYou: 'open' })]
  store.addTask(task('first'))
  expect(queue().state().holdUps['ever-news']).toMatchObject({ kind: 'sessions', more: [{ kind: 'asking', questions: [`${SAM}-1`] }] })
})
it.each([
  ['closed', () => sam('offline', [])],
  ['sessions', () => sam('idle', ['a', 'b'])],
  ['busy', () => sam('working')],
])('says that a queue waits because of: %s', (kind, prepare) => {
  prepare()
  store.addTask(task('first'))
  expect(queue().state().holdUps['ever-news']).toMatchObject({ kind, personId: SAM })
})
it('says when a project has no worker', () => {
  store.addTask(task('first', { repo: 'nowhere' }))
  expect(queue().state().holdUps['nowhere']).toEqual({ kind: 'none', text: 'nowhere has no worker yet.' })
})
