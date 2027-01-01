import { expect, it } from 'vitest'
import { talkAbout } from '../../src/shared/talk.ts'
import type { Task } from '../../src/shared/tasks.ts'
import type { Item } from '../../src/shared/types.ts'
import { item, reply } from '../items.ts'

const at = (m: number) => `2027-01-01T10:${String(m).padStart(2, '0')}:00.000Z`
const task = (o: Partial<Task> = {}, decision: string | null = null, decidedAt?: string): Task => ({ id: 'find', repo: 'ever-admin', title: 'Find', goal: 'G', notIncluded: '', doneWhen: '', status: 'done', position: 1, at: at(0), author: null, workflow: null, startedAt: at(1), endedAt: at(5), report: 'Take A.', request: { id: 'r', name: 'S', after: [], missing: [], showFirst: true, decision, ...(decidedAt && { decidedAt }) }, ...o })
const said = (id: string, m: number, text = id): Item => ({ ...item({ from: 'alex' }), id, kind: 'closing', via: 'closing', to: { type: 'you' }, forYou: null, text, at: at(m) })
const wrote = (id: string, m: number, o: object = {}): Item => ({ ...reply('alex', id, { answers: null, ...o }), id, at: at(m) })
const ids = (t: Task, items: Item[], tasks = [t]) => talkAbout(t, tasks, items, 'alex').map((i) => i.id)
const done = said('done', 5)

it('is what was written since the first question about the result, in its order', () => {
  expect(ids(task(), [said('before', 2), done, wrote('other', 6), said('chatter', 7), said('a1', 9), wrote('q1', 8, { answers: 'done' }), wrote('q2', 10), said('a2', 11)])).toEqual(['q1', 'a1', 'q2', 'a2'])
})
it('is empty while nobody asked, or the result is not there', () => {
  expect(ids(task(), [done, said('a', 8)])).toEqual([])
  expect(ids(task({ endedAt: null, status: 'working' }), [done, wrote('q', 8, { answers: 'done' })])).toEqual([])
})
it('counts any message when the answer with the result is gone', () => {
  expect(ids(task(), [said('chatter', 6), wrote('q', 7), said('a', 8)])).toEqual(['q', 'a'])
})
it('leaves out messages to everyone, EverTower’s own ones and those of others', () => {
  const items = [done, wrote('q', 6, { answers: 'done' }), wrote('all', 7, { audience: 'all' }), wrote('task-x', 8), { ...said('sam', 9), from: { type: 'person' as const, personId: 'sam' } }]
  expect(ids(task(), items)).toEqual(['q'])
})
it('ends with the decision, and when the worker gets something else to do', () => {
  const items = [done, wrote('q', 6, { answers: 'done' }), said('a', 7), wrote('later', 9), said('later2', 10)]
  expect(ids(task({}, 'B', at(8)), items)).toEqual(['q', 'a'])
  const t = task()
  expect(ids(t, items, [t, task({ id: 'next', startedAt: at(8), endedAt: null, status: 'working' })])).toEqual(['q', 'a'])
})
