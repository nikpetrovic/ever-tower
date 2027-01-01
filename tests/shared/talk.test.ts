import { expect, it } from 'vitest'
import { talkAbout } from '../../src/shared/talk.ts'
import type { Task } from '../../src/shared/tasks.ts'
import type { Item } from '../../src/shared/types.ts'
import { item, reply } from '../items.ts'

const at = (m: number) => `2027-01-01T10:${String(m).padStart(2, '0')}:00.000Z`
const task = (o: Partial<Task> = {}, decision: string | null = null): Task => ({ id: 'find', repo: 'ever-admin', title: 'Find', goal: 'G', notIncluded: '', doneWhen: '', status: 'done', position: 1, at: at(0), author: null, workflow: null, startedAt: at(1), endedAt: at(5), report: 'Take A.', request: { id: 'r', name: 'S', after: [], missing: [], showFirst: true, decision }, ...o })
const said = (id: string, m: number, text = id): Item => ({ ...item({ from: 'alex' }), id, kind: 'closing', via: 'closing', to: { type: 'you' }, forYou: null, text, at: at(m) })
const wrote = (id: string, m: number, o: object = {}): Item => ({ ...reply('alex', id, { answers: null, ...o }), id, at: at(m) })
const ids = (t: Task, items: Item[], tasks = [t]) => talkAbout(t, tasks, items, 'alex').map((i) => i.id)
const done = said('done', 5)

it('is the questions about the result and the answers to them, in their order', () => {
  expect(ids(task(), [said('before', 2), done, wrote('other', 6), said('chatter', 7), said('a1', 9), wrote('q1', 8, { answers: 'done' }), wrote('q2', 10, { answers: 'a1' }), said('a2', 11)])).toEqual(['q1', 'a1', 'q2', 'a2'])
})
it('leaves out what was written about something else, or in another conversation', () => {
  const items = [done, wrote('q', 6, { answers: 'done' }), wrote('else', 7), wrote('old', 8, { answers: 'before' }), { ...said('private', 9), chat: 'c2' }, said('a', 10)]
  expect(ids(task(), items)).toEqual(['q', 'a'])
})
it('leaves out replies to the terminal, to colleagues and from another session', () => {
  const inSession = (i: Item, sessionId = 's1'): Item => ({ ...i, sessionId })
  const items = [inSession(done), wrote('q', 6, { answers: 'done' }), { ...inSession(said('typed', 7)), typedAt: at(6) }, { ...inSession(said('colleague', 8)), to: null }, inSession(said('elsewhere', 9), 's2'), inSession(said('a', 10))]
  expect(ids(task(), items)).toEqual(['q', 'a'])
})
it('is empty while nobody asked, or the task isn’t done', () => {
  expect(ids(task(), [done, said('a', 8)])).toEqual([])
  expect(ids(task({ endedAt: null, status: 'working' }), [done, wrote('q', 8, { answers: 'done' })])).toEqual([])
})
it('counts messages that answer nothing when the answer with the result is gone', () => {
  expect(ids(task(), [said('chatter', 6), wrote('q', 7), said('a', 8), wrote('q2', 9, { answers: 'a' })])).toEqual(['q', 'a', 'q2'])
})
it('leaves out messages to everyone, EverTower’s own ones and those of others', () => {
  const items = [done, wrote('q', 6, { answers: 'done' }), wrote('all', 7, { audience: 'all', answers: 'q' }), wrote('task-x', 8, { answers: 'done' }), { ...said('sam', 9), from: { type: 'person' as const, personId: 'sam' } }]
  expect(ids(task(), items)).toEqual(['q'])
})
it('ends when the worker gets something else to do', () => {
  const t = task()
  expect(ids(t, [done, wrote('q', 6, { answers: 'done' }), said('a', 7), said('later', 10)], [t, task({ id: 'next', startedAt: at(8), endedAt: null, status: 'working' })])).toEqual(['q', 'a'])
})
