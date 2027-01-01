import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, expect, it } from 'vitest'
import { buildServer } from '../../src/server/http.ts'
import { createQueue } from '../../src/server/queue.ts'
import { openStore } from '../../src/server/store.ts'
import type { Store } from '../../src/server/store.ts'
import type { Task } from '../../src/shared/tasks.ts'
import type { PersonState } from '../../src/shared/types.ts'
import { testConfig } from '../config.ts'

let store: Store, app: ReturnType<typeof buildServer>, states: PersonState[]
const content = (o: object = {}) => ({ repo: 'ever-news', title: 'Export', goal: 'All orders', notIncluded: '', doneWhen: '', workflow: null, ...o })
const call = (method: 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) => app.inject({ method, url, payload, headers: { host: 'localhost:4317' } })
const add = async (o: object = {}) => (await call('POST', '/api/tasks', content(o))).json<Task>()
const seen = ({ repo, title, goal, notIncluded, doneWhen }: Task) => ({ repo, title, goal, notIncluded, doneWhen })
const act = (t: Task, what: string, o: object = {}) => call('POST', `/api/tasks/${t.id}/actions`, { do: what, ...o })
const status = (t: Task) => store.tasks().find((x) => x.id === t.id)?.status

beforeEach(() => {
  store = openStore(':memory:', testConfig)
  states = [{ personId: 'news-worker', status: 'working', sessions: ['sam'] }]
  const queue = createQueue({ store, items: () => [], states: () => states, send: async () => {} })
  app = buildServer({ config: { ...testConfig, dataDir: mkdtempSync(join(tmpdir(), 'queue-')) }, store, collector: { states: () => states, running: () => [], rolesWithFiles: () => [], items: () => [], warnings: () => [], subscribe: () => () => {} }, outbox: {}, queue } as never)
})

it('adds a draft, and puts it into the queue only as the page showed it', async () => {
  const t = await add()
  expect(status(t)).toBe('draft')
  expect((await act(t, 'queue')).statusCode).toBe(409)
  await call('PUT', `/api/tasks/${t.id}`, content({ goal: 'Something else' }))
  expect((await act(t, 'queue', { seen: seen(t) })).statusCode).toBe(409)
  expect((await act(t, 'queue', { seen: { ...seen(t), goal: 'Something else' } })).statusCode).toBe(204)
  expect(status(t)).toBe('waiting')
})
it('changes the order, and takes a task out again', async () => {
  const [a, b] = [await add({ title: 'A' }), await add({ title: 'B' })]
  for (const t of [a, b]) await act(t, 'queue', { seen: seen(t) })
  await act(b, 'next')
  expect(store.tasks().map((t) => t.title)).toEqual(['B', 'A'])
  await act(b, 'draft')
  expect(status(b)).toBe('draft')
})
it('puts a task on hold, where it can be edited, and back at the end of the queue', async () => {
  const [a, b] = [await add({ title: 'A' }), await add({ title: 'B' })]
  for (const t of [a, b]) await act(t, 'queue', { seen: seen(t) })
  expect((await act(a, 'hold')).statusCode).toBe(204)
  expect((await act(a, 'hold')).statusCode).toBe(409)
  expect((await call('PUT', `/api/tasks/${a.id}`, content({ title: 'A', goal: 'Less' }))).statusCode).toBe(204)
  expect([status(a), (await act(a, 'back', { seen: seen(a) })).statusCode]).toEqual(['onHold', 409])
  expect((await act(a, 'queue', { seen: { ...seen(a), goal: 'Less' } })).statusCode).toBe(409)
  expect((await act(a, 'back', { seen: { ...seen(a), goal: 'Less' } })).statusCode).toBe(204)
  expect(store.tasks().map((t) => [t.title, t.status])).toEqual([['B', 'waiting'], ['A', 'waiting']])
})
it('brings a draft back as a draft', async () => {
  const t = await add()
  await act(t, 'hold')
  expect((await act(t, 'back', { seen: seen(t) })).statusCode).toBe(204)
  expect(status(t)).toBe('draft')
})
it('gives it to a free worker at once, who then keeps it', async () => {
  states = [{ personId: 'news-worker', status: 'idle', sessions: ['sam'] }]
  const t = await add()
  await act(t, 'queue', { seen: seen(t) })
  expect(status(t)).toBe('working')
  expect((await call('PUT', `/api/tasks/${t.id}`, content())).statusCode).toBe(409)
  expect((await call('DELETE', `/api/tasks/${t.id}`)).statusCode).toBe(409)
  expect((await act(t, 'done')).statusCode).toBe(204)
  expect((await act(t, 'again')).statusCode).toBe(204)
  expect(status(t)).toBe('draft')
  expect((await call('DELETE', `/api/tasks/${t.id}`)).statusCode).toBe(204)
  expect(store.tasks()).toEqual([])
})
it('refuses unknown projects and workflows, and empty tasks', async () => {
  for (const o of [{ repo: 'x' }, { workflow: 'x' }, { title: ' ' }, { goal: '' }]) expect((await call('POST', '/api/tasks', content(o))).statusCode, JSON.stringify(o)).toBe(400)
})
