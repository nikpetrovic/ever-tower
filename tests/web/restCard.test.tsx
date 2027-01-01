// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Task, TaskStatus } from '../../src/shared/tasks.ts'
import { MessageText } from '../../src/web/MessageText.tsx'
import { DirectoryContext } from '../../src/web/people.tsx'
import { TasksContext } from '../../src/web/RestCard.tsx'

const calls = vi.fn(async (_url: string, _init?: { method: string; body?: string }) => new Response(null, { status: 204 }))
beforeEach(() => { calls.mockClear(); vi.stubGlobal('fetch', calls) })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const henry = { id: 'henry', repo: 'x', role: 'coordinator', name: 'Henry', photo: '/x.jpg' }
const task = (title: string, status: TaskStatus, o: Partial<Task> = {}): Task => ({ id: title, repo: 'ever-news', title, goal: `Goal of ${title}`, notIncluded: '', doneWhen: '', status, position: 1, at: '2026-12-30T10:00:00.000Z', author: null, workflow: null, startedAt: null, endedAt: null, report: null, request: { id: 'r', name: 'Game pages', after: [], missing: [], showFirst: false, decision: null }, ...o })
const show = (text: string, tasks: Task[] | null) => render(
  <DirectoryContext value={{ people: [henry], everyone: [henry], states: [], yourPhoto: null, openPerson: () => {} }}><TasksContext value={tasks}><MessageText text={text} /></TasksContext></DirectoryContext>)
const HOLD = '```on hold\nrequest: Game pages\n```'
const BACK = '```bring back\nrequest: Game pages\n```'
const body = () => JSON.parse(calls.mock.calls[0]![1]!.body!)

it.each([HOLD, BACK])('shows what rests, who put it there, and brings it back with one click', async (text) => {
  show(text, [task('Write', 'done'), task('Build', 'onHold', { heldBy: 'henry' })])
  const card = document.querySelector('.rest-card')!
  for (const t of ['Game pages', 'On hold', 'Henry put it there', 'Goal of Build']) expect(card.textContent).toContain(t)
  await userEvent.click(screen.getByRole('button', { name: 'Put back into the queue' }))
  expect(calls.mock.calls[0]![0]).toBe('/api/requests/r/start')
  expect(body()).toMatchObject({ from: 'onHold', seen: [{ title: 'Build', goal: 'Goal of Build' }] })
})
it('offers to put it on hold when that didn’t happen', async () => {
  show(HOLD, [task('Build', 'waiting')])
  expect(document.querySelector('.rest-card')!.textContent).toContain('Not on hold')
  await userEvent.click(screen.getByRole('button', { name: 'Put on hold' }))
  expect(calls.mock.calls[0]![0]).toBe('/api/requests/r/hold')
})
it('brings back a single task', async () => {
  show('```bring back\nproject: ever-news\ntask: Export\n```', [{ ...task('Export', 'onHold'), request: undefined } as never])
  await userEvent.click(screen.getByRole('button', { name: 'Put back into the queue' }))
  expect([calls.mock.calls[0]![0], body().do, body().seen.title]).toEqual(['/api/tasks/Export/actions', 'back', 'Export'])
})
it('says which tasks were never started, and that they stay drafts', () => {
  show(BACK, [task('Build', 'onHold'), task('Extra', 'onHold', { wasDraft: true })])
  expect(document.querySelector('.rest-card')!.textContent).toContain('Drafts come back as drafts')
  cleanup()
  show(BACK, [task('Extra', 'onHold', { wasDraft: true })])
  expect(screen.getByRole('button', { name: 'Bring back as a draft' })).toBeTruthy()
})
it('has no button when there is nothing to do', () => {
  show(BACK, [task('Build', 'working')])
  expect(screen.queryByRole('button')).toBeNull()
  cleanup()
  show(HOLD, [])
  expect(document.querySelector('.rest-card')!.textContent).toContain('finds no open work')
})
it('stays a block of code when it says more', () => {
  show('```on hold\nrequest: Game pages\nAnd push it\n```', [task('Build', 'waiting')])
  expect([document.querySelector('.rest-card'), document.querySelector('.text')!.textContent!.includes('And push it')]).toEqual([null, true])
})
