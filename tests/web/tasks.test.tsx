// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Progress } from '../../src/shared/steps.ts'
import type { Task } from '../../src/shared/tasks.ts'
import type { TaskRequest } from '../../src/shared/requests.ts'
import type { Person } from '../../src/shared/types.ts'
import { TasksDialog } from '../../src/web/TasksDialog.tsx'

const task = (id: string, o: Partial<Task> = {}): Task => ({ id, repo: 'ever-news', title: id, goal: 'G', notIncluded: '', doneWhen: '', status: 'draft', position: 1, at: '2026-12-30T10:00:00.000Z', author: null, workflow: null, startedAt: null, endedAt: null, report: null, ...o })
const people = ['ever-admin', 'ever-news'].map((repo): Person => ({ id: repo, repo, role: 'worker', name: repo, photo: '/x.jpg' }))
const part = (o: Partial<TaskRequest> = {}): TaskRequest => ({ id: 'r', name: 'Sports', after: [], missing: [], showFirst: false, decision: null, ...o })
const find = task('find', { repo: 'ever-admin', request: part({ showFirst: true }) })
const build = task('build', { request: part({ after: ['find'] }) })
const calls = vi.fn(async (_url: string, _init?: { method: string; body?: string }) => new Response(null, { status: 204 }))
const show = (tasks: Task[], holdUps = {}, progress: Record<string, Progress> = {}, first: string | null = null) => render(<TasksDialog first={first} queue={{ tasks, holdUps, progress }} projects={['ever-admin', 'ever-news']} people={people} workflows={[]} onClose={() => {}} onSaved={async () => {}} />)
const click = (name: string) => userEvent.click(screen.getByRole('button', { name }))
beforeEach(() => { calls.mockClear(); vi.stubGlobal('fetch', calls) })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('puts a draft into the queue with what it shows', async () => {
  show([task('a:0', { title: 'Export' })])
  await click('Put into the queue')
  const [url, init] = calls.mock.calls[0]!
  expect(url).toBe('/api/tasks/a%3A0/actions')
  expect(JSON.parse(init!.body!)).toEqual({ do: 'queue', seen: { repo: 'ever-news', title: 'Export', goal: 'G', notIncluded: '', doneWhen: '' } })
})
it('shows what needs the user first, and why the queue waits', () => {
  show([task('b', { status: 'waiting' }), task('a', { status: 'needsYou', report: 'May I merge?' })], { 'ever-news': 'Sam has another task.' })
  expect(within(screen.getByRole('region', { name: 'Needs you' })).getByText('May I merge?')).toBeTruthy()
  expect(screen.getByText('Waiting: Sam has another task.')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Do this next' })).toBeNull()
})
it('doesn’t queue a task of an unknown project, but lets the user choose one', async () => {
  show([task('a', { repo: 'nowhere' })])
  expect(screen.queryByRole('button', { name: 'Put into the queue' })).toBeNull()
  await click('Edit')
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save' }).disabled).toBe(true)
})
it('writes a new task', async () => {
  show([])
  await click('New task')
  await userEvent.type(screen.getByLabelText('Title'), 'Export')
  await userEvent.type(screen.getByLabelText('What should be reached'), 'All orders')
  await click('Save')
  expect(JSON.parse(calls.mock.calls[0]![1]!.body!)).toMatchObject({ repo: 'ever-admin', title: 'Export', goal: 'All orders' })
})
it('says when something went wrong', async () => {
  calls.mockResolvedValueOnce(new Response(JSON.stringify({ message: 'It has changed.' }), { status: 409 }))
  show([task('a')])
  await click('Put into the queue')
  expect((await screen.findByRole('alert')).textContent).toBe('It has changed.')
})
it('shows a request in its order, and starts all of it with one click', async () => {
  show([build, find])
  expect(screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toEqual(['find', 'build'])
  expect(screen.queryByRole('button', { name: 'Put into the queue' })).toBeNull()
  await click('Start all')
  const [url, init] = calls.mock.calls[0]!
  expect(url).toBe('/api/requests/r/start')
  expect(JSON.parse(init!.body!).seen.map((t: Task) => t.id)).toEqual(['find', 'build'])
})
it('says why a request can’t start', () => {
  show([task('a', { request: part({ missing: ['x'] }) })])
  expect(screen.getByRole('status').textContent).toContain('“x”, which isn’t in this request')
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Start all' }).disabled).toBe(true)
})
it('asks for a decision about the result, and sends it', async () => {
  show([{ ...find, status: 'done', report: 'Take A.', endedAt: '2026-12-31T10:00:00.000Z' }, { ...build, status: 'waiting' }])
  expect(screen.getByText('Take A.')).toBeTruthy()
  expect(screen.getByText('“build” waits for your decision about “find”.')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Agree and continue' })).toBeTruthy()
  await userEvent.type(screen.getByLabelText('Your decision'), 'B')
  await click('Send and continue')
  expect([calls.mock.calls[0]![0], JSON.parse(calls.mock.calls[0]![1]!.body!)]).toEqual(['/api/tasks/find/decision', { text: 'B', seen: 'Take A.' }])
})
it('leads from a task of a project to its request, and deletes the request', async () => {
  show([find, build])
  await userEvent.click(within(screen.getByRole('navigation', { name: 'Projects' })).getByRole('button', { name: /^ever-news/ }))
  expect(screen.queryByRole('button', { name: 'Start all' })).toBeNull()
  await userEvent.click(within(screen.getByRole('region', { name: 'Tasks of the project' })).getByRole('button', { name: 'Sports' }))
  await click('Delete this request')
  expect(calls.mock.calls[0]).toMatchObject(['/api/requests/r', { method: 'DELETE' }])
})

const progress = (marks: string, added = 0): Progress => ({ at: '2026-12-31T10:00:00.000Z', added, steps: [...marks].map((c, i) => ({ text: `Step ${i + 1}`, mark: c === 'x' ? 'done' : c === '>' ? 'now' : 'open' })) })
const bar = (name: string) => screen.getByRole('progressbar', { name })
it('shows how far a task is, from its ticked steps', () => {
  show([task('a', { status: 'working', startedAt: '2026-12-31T09:00:00.000Z' })], {}, { a: progress('xx> ', 1) })
  expect(bar('Progress of “a”').getAttribute('aria-valuenow')).toBe('50')
  expect(screen.getByText('2 of 4 steps done')).toBeTruthy()
  expect(screen.getByText('Step 3').closest('li')!.getAttribute('aria-current')).toBe('step')
  expect(screen.getByText(/1 step was added since the start/)).toBeTruthy()
})
it('claims no percentage without steps, and no 100 before the task is done', () => {
  show([task('a', { status: 'working' })])
  expect(bar('Progress of “a”').hasAttribute('aria-valuenow')).toBe(false)
  expect(screen.getByText('ever-news hasn’t written down the steps yet.')).toBeTruthy()
  cleanup()
  show([task('a', { status: 'working' })], {}, { a: progress('xx') })
  expect(bar('Progress of “a”').getAttribute('aria-valuenow')).toBe('99')
  expect(screen.getByText('All steps done. ever-news still has to finish the task.')).toBeTruthy()
})
it('says that a task waits for the user instead of looking busy', () => {
  show([task('a', { status: 'needsYou', report: 'Please restart it.' })], {}, { a: progress('x>') })
  expect(screen.getByText('1 of 2 steps done. It waits for you.')).toBeTruthy()
  expect(bar('Progress of “a”').className).toContain('needsYou')
})
it('shows the tasks of a request in boxes, and opens the one that was clicked in the menu', () => {
  show([{ ...find, status: 'working' }, { ...build, status: 'waiting' }, task('other')], {}, { find: progress('x>') }, 'find')
  const track = screen.getByRole('list', { name: 'Tasks in their order' })
  expect(within(track).getAllByRole('button').map((b) => b.querySelector('.pill')!.textContent)).toEqual(['In progress 50%', 'In the queue'])
  expect(screen.getByText(/0 of 2 tasks done/)).toBeTruthy()
})
it('shows every part of a draft before it is started', () => {
  const block = (text: string) => `\`\`\`task\n${text}\nproject: a\ntitle: b\ngoal: c\n\`\`\``
  show([task('a', { goal: block('Hidden one'), notIncluded: block('Hidden two'), doneWhen: '```steps\n[x] Fine\nHidden three\n```' })])
  for (const t of [/Hidden one/, /Hidden two/, /Hidden three/]) expect(screen.getByText(t)).toBeTruthy()
})
