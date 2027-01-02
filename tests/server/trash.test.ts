import { randomUUID } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { buildServer } from '../../src/server/http.ts'
import { createQueue } from '../../src/server/queue.ts'
import { openStore } from '../../src/server/store.ts'
import type { Store } from '../../src/server/store.ts'
import { SIGNAL } from '../../src/shared/signal.ts'
import type { Task } from '../../src/shared/tasks.ts'
import type { TrashEntry } from '../../src/shared/trash.ts'
import type { Workflow } from '../../src/shared/workflows.ts'
import { testConfig } from '../config.ts'

let file: string, store: Store, app: ReturnType<typeof buildServer>, send: ReturnType<typeof vi.fn<() => Promise<void>>>
const call = (method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) => app.inject({ method, url, payload, headers: { host: 'localhost:4317' } })
const trash = async () => (await call('GET', '/api/trash')).json<TrashEntry[]>()
const remove = async (url: string) => expect((await call('DELETE', url)).statusCode).toBe(204)
const restore = async (name: string) => { const r = await call('POST', `/api/trash/${(await trash()).find((e) => e.name === name)!.id}/restore`); return r.statusCode === 204 ? 'restored' : r.json<{ message: string }>().message }
const task = (id: string, o: Partial<Task> = {}): Task => ({ id, repo: 'ever-news', title: id, goal: 'All orders', notIncluded: '', doneWhen: '', status: 'draft', position: 1, at: '2026-12-30T10:00:00.000Z', author: null, workflow: null, startedAt: null, endedAt: null, report: null, ...o })
const part = (id: string, after: string[] = [], o: Partial<Task> = {}) => task(id, { ...o, request: { id: 'r', name: 'Game pages', after, missing: [], showFirst: false, decision: null } })
const flow = (o: Partial<Workflow> = {}): Workflow => ({ id: randomUUID(), repo: 'ever-news', name: 'Software', isDefault: true, steps: [{ id: randomUUID(), role: 'reviewer', task: 'Review.', when: { every: 1 }, then: 'worker' }], ...o })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-02T12:00:00Z') })
  file = join(mkdtempSync(join(tmpdir(), 'trash-')), 'tower.db')
  store = openStore(file, testConfig)
  send = vi.fn(async () => {})
  const queue = createQueue({ store, items: () => [], states: () => [{ personId: 'news-worker', status: 'idle', sessions: ['sam'] }], send })
  const collector = { states: () => [], running: () => [], rolesWithFiles: () => store.roles(), items: () => [], warnings: () => [], subscribe: () => () => {}, helperFor: () => ({ agent: 'a', obstacle: null, path: null, tools: null, print: 'p', text: '' }) }
  app = buildServer({ config: { ...testConfig, dataDir: mkdtempSync(join(tmpdir(), 'trash-')) }, store, collector, queue, workflows: {}, outbox: {} } as never)
})
afterEach(() => { vi.useRealTimers(); return app.close() })

it('keeps a deleted task, and restores it once', async () => {
  store.addTask(task('Export', { status: 'done', report: 'Built.' }))
  const before = store.tasks()
  await remove('/api/tasks/Export')
  expect(await trash()).toEqual([{ id: expect.any(String), kind: 'task', name: 'Export', project: 'ever-news', at: '2027-01-02T12:00:00.000Z' }])
  const { id } = (await trash())[0]!
  expect(await restore('Export')).toBe('restored')
  expect([store.tasks(), await trash()]).toEqual([before, []])
  expect((await call('POST', `/api/trash/${id}/restore`)).statusCode).toBe(404)
})
it('never starts a task by restoring it', async () => {
  store.addTask(task('Export', { status: 'waiting' }))
  await remove('/api/tasks/Export')
  await restore('Export')
  expect(store.tasks()[0]!.status).toBe('draft')
  expect(send).not.toHaveBeenCalled()
})
it('restores a request with all its tasks, as one entry', async () => {
  for (const t of [part('API', [], { status: 'done' }), part('Page', ['API'])]) store.addTask(t)
  await remove('/api/requests/r')
  expect(store.tasks()).toEqual([])
  expect(await trash()).toMatchObject([{ kind: 'request', name: 'Game pages' }])
  await restore('Game pages')
  expect(store.tasks().map((t) => [t.title, t.status])).toEqual([['API', 'done'], ['Page', 'draft']])
})
it('restores the task that another one needs first', async () => {
  for (const t of [part('API'), part('Page', ['API'])]) store.addTask(t)
  await remove('/api/tasks/Page')
  await remove('/api/requests/r')
  expect(await restore('Page')).toBe('This task needs another one that is in the trash too. Restore “Game pages” first.')
  await restore('Game pages')
  expect(await restore('Page')).toBe('restored')
})
it('restores a workflow as it was, also as the default', async () => {
  const [a, b] = [flow(), flow({ name: 'Small', isDefault: false })]
  for (const w of [a, b]) store.saveWorkflow(w, '2026-12-30T10:00:00.000Z')
  await remove(`/api/workflows/${a.id}`)
  expect(store.workflows()).toMatchObject([{ name: 'Small', isDefault: true }])
  expect(await trash()).toMatchObject([{ kind: 'workflow', project: 'ever-news' }])
  expect(await restore('Software')).toBe('restored')
  expect(store.workflows().find((w) => w.id === a.id)).toEqual({ ...a, at: '2026-12-30T10:00:00.000Z' })
  expect(store.workflows().filter((w) => w.isDefault)).toHaveLength(1)
})
it('keeps what can’t be restored yet, and says why', async () => {
  const a = flow()
  store.saveWorkflow(a, '2026-12-30T10:00:00.000Z')
  await remove(`/api/workflows/${a.id}`)
  store.saveWorkflow(flow(), '2026-12-31T10:00:00.000Z')
  expect(await restore('Software')).toContain('There is already a workflow')
  expect(await trash()).toHaveLength(1)
})
it('restores a role, unless its name is taken', async () => {
  const role = { id: 'x', name: 'Poet', description: 'Writes poems' }
  store.saveRole(role)
  await remove('/api/roles/x')
  store.saveRole({ id: 'y', name: 'poet', description: '' })
  expect(await restore('Poet')).toContain('exists already')
  store.deleteRole({ id: 'y', name: 'poet', description: '' })
  expect(await restore('Poet')).toBe('restored')
  expect(store.roles()).toContainEqual(role)
})
it('restores a conversation under the same id, so that its messages are in it again', async () => {
  const chat = { id: 'c', name: 'Exports', members: ['news-worker'], updates: 'none' as const }
  store.saveConversation(chat)
  await remove('/api/conversations/c')
  await restore('Exports')
  expect(store.conversations().at(-1)).toEqual(chat)
})
it('restores a conversation with Signal closed, so that nothing goes to the phone', async () => {
  store.saveConversation({ id: 'c', name: 'Phone', members: ['news-worker', SIGNAL], updates: 'none' })
  await remove('/api/conversations/c')
  await restore('Phone')
  expect(store.conversations().at(-1)).toMatchObject({ id: 'c', closed: true })
})
it('restores connected projects with their agreement', async () => {
  const group = { id: 'g', name: 'API', projects: ['ever-news', 'ever-admin'], at: '2026-12-30T10:00:00.000Z' }
  store.saveGroup(group)
  store.setAgreement('g', { text: 'Same names.', at: group.at })
  await remove('/api/groups/g')
  await restore('API')
  expect([store.groups(), store.agreementOf('g')?.text]).toEqual([[group], 'Same names.'])
})
it('puts nothing there that didn’t exist, or couldn’t be deleted', async () => {
  store.addTask(task('Export', { status: 'working' }))
  expect((await call('DELETE', '/api/tasks/Export')).statusCode).toBe(409)
  for (const url of ['tasks', 'requests', 'workflows', 'conversations', 'groups']) await remove(`/api/${url}/nothing`)
  expect(await trash()).toEqual([])
})
const textOf = (id: string) => {
  const db = new DatabaseSync(file, { readOnly: true })
  try { return { ...db.prepare('SELECT title, goal FROM tasks WHERE id = ?').get(id) } } finally { db.close() }
}
it('deletes one thing forever, with its text, and keeps the others', async () => {
  for (const id of ['Old', 'New']) store.addTask(task(id, { goal: 'Secret plan' }))
  for (const id of ['Old', 'New']) await remove(`/api/tasks/${id}`)
  const { id } = (await trash()).find((e) => e.name === 'Old')!
  await remove(`/api/trash/${id}`)
  expect((await trash()).map((e) => e.name)).toEqual(['New'])
  expect([textOf('Old'), textOf('New')]).toEqual([{ title: '', goal: '' }, { title: 'New', goal: 'Secret plan' }])
  expect((await call('POST', `/api/trash/${id}/restore`)).statusCode).toBe(404)
  expect((await call('DELETE', `/api/trash/${id}`)).statusCode).toBe(204)
  expect(store.addTask(task('Old'))).toBe(false)
})
it('empties only what the user saw', async () => {
  const flowA = flow()
  store.saveWorkflow(flowA, '2026-12-30T10:00:00.000Z')
  store.addTask(task('Export', { goal: 'Secret plan' }))
  await remove(`/api/workflows/${flowA.id}`)
  await remove('/api/tasks/Export')
  const ids = (await trash()).map((e) => e.id)
  store.saveRole({ id: 'x', name: 'Poet', description: '' })
  await remove('/api/roles/x')
  expect((await call('POST', '/api/trash/empty', { ids })).statusCode).toBe(204)
  expect((await trash()).map((e) => e.name)).toEqual(['Poet'])
  expect(textOf('Export')).toEqual({ title: '', goal: '' })
  expect((await call('POST', '/api/trash/empty', { ids: 'all' })).statusCode).toBe(400)
})
it('shows the newest first, and forgets everything after 7 days', async () => {
  for (const id of ['Old', 'New']) store.addTask(task(id, { goal: 'Secret plan' }))
  await remove('/api/tasks/Old')
  vi.setSystemTime(new Date('2027-01-05T12:00:00Z'))
  await remove('/api/tasks/New')
  expect((await trash()).map((e) => e.name)).toEqual(['New', 'Old'])
  const old = (await trash())[1]!.id
  vi.setSystemTime(new Date('2027-01-09T12:00:00Z'))
  expect((await call('POST', `/api/trash/${old}/restore`)).statusCode).toBe(404)
  expect((await trash()).map((e) => e.name)).toEqual(['New'])
  // Its id stays, so that the same draft in an old reply doesn't come back.
  expect(store.addTask(task('Old'))).toBe(false)
  const db = new DatabaseSync(file, { readOnly: true })
  expect({ ...db.prepare("SELECT title, goal FROM tasks WHERE id = 'Old'").get() }).toEqual({ title: '', goal: '' })
  db.close()
})
