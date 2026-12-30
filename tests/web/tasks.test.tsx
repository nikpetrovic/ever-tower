// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Task } from '../../src/shared/tasks.ts'
import { TasksDialog } from '../../src/web/TasksDialog.tsx'

const task = (id: string, o: Partial<Task> = {}): Task => ({ id, repo: 'ever-news', title: id, goal: 'G', notIncluded: '', doneWhen: '', status: 'draft', position: 1, at: '2026-12-30T10:00:00.000Z', author: null, workflow: null, startedAt: null, endedAt: null, report: null, ...o })
const calls = vi.fn(async (_url: string, _init?: { method: string; body?: string }) => new Response(null, { status: 204 }))
const show = (tasks: Task[], holdUps = {}) => render(<TasksDialog queue={{ tasks, holdUps }} projects={['ever-admin', 'ever-news']} people={[]} workflows={[]} onClose={() => {}} onSaved={async () => {}} />)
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
