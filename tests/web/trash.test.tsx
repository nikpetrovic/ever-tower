// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { TrashEntry } from '../../src/shared/trash.ts'
import { TrashPage } from '../../src/web/TrashPage.tsx'

const ago = (days: number) => new Date(Date.now() - days * 24 * 60 * 60_000).toISOString()
const entry = (o: Partial<TrashEntry> = {}): TrashEntry => ({ id: 'e', kind: 'task', name: 'Export', project: 'ever-news', at: ago(2), ...o })
const requests: unknown[] = []
let entries: TrashEntry[], problem: string | null
const calls = vi.fn(async (url: string, init?: { method: string; body?: string }) => {
  if (!init) return Response.json(entries)
  requests.push([init.method, url, init.body])
  if (problem) return Response.json({ message: problem }, { status: 409 })
  entries = []
  return new Response(null, { status: 204 })
})
const onSaved = vi.fn(async () => {})
const show = () => render(<TrashPage onSaved={onSaved} />)
beforeEach(() => { requests.length = 0; calls.mockClear(); onSaved.mockClear(); problem = null; entries = [entry()]; vi.stubGlobal('fetch', calls) })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('shows what was deleted, and how long it can still be restored', async () => {
  entries = [entry(), entry({ id: 'f', kind: 'conversation', name: 'Exports', project: undefined, at: ago(6.5) })]
  show()
  const [a, b] = await screen.findAllByRole('listitem')
  expect(a!.textContent).toContain('ever-news')
  expect(a!.textContent).toContain('5 days left')
  expect(b!.textContent).toContain('Exports')
  expect(b!.textContent).toContain('1 day left')
})
it('restores with one click, and says where it is now', async () => {
  show()
  await userEvent.click(await screen.findByRole('button', { name: 'Restore Export' }))
  expect(calls).toHaveBeenCalledWith('/api/trash/e/restore', expect.objectContaining({ method: 'POST' }))
  expect((await screen.findByRole('status')).textContent).toBe('“Export” is back. You find it in Tasks.')
  expect(onSaved).toHaveBeenCalled()
  expect(screen.queryByRole('listitem')).toBeNull()
})
it('says why something can’t be restored, and keeps it', async () => {
  problem = 'The name is taken'
  show()
  await userEvent.click(await screen.findByRole('button', { name: 'Restore Export' }))
  expect((await screen.findByRole('alert')).textContent).toBe('The name is taken')
  expect(screen.getByRole('listitem')).toBeTruthy()
})
it('explains itself when it is empty', async () => {
  entries = []
  show()
  expect(await screen.findByText(/The trash is empty/)).toBeTruthy()
})
it('has a section for each kind of thing that is there', async () => {
  entries = [entry({ id: 'c', kind: 'conversation', name: 'Chat' }), entry(), entry({ id: 'r', kind: 'request', name: 'Game pages' })]
  show()
  const tasks = await screen.findByRole('region', { name: 'Tasks (2)' })
  expect(within(tasks).getAllByRole('listitem').map((li) => li.querySelector('b')!.textContent)).toEqual(['Export', 'Game pages'])
  expect(tasks.textContent).toContain('Request with its tasks')
  expect(screen.getAllByRole('region').map((r) => r.getAttribute('aria-label'))).toEqual(['Tasks (2)', 'Conversations (1)'])
})
it('deletes forever only after a second click', async () => {
  show()
  await userEvent.click(await screen.findByRole('button', { name: 'Delete Export forever' }))
  expect(requests).toEqual([])
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  await userEvent.click(screen.getByRole('button', { name: 'Delete Export forever' }))
  await userEvent.click(screen.getByRole('button', { name: 'Yes, delete Export forever' }))
  expect(requests).toEqual([['DELETE', '/api/trash/e', undefined]])
  expect((await screen.findByRole('status')).textContent).toBe('“Export” is deleted forever.')
})
it('empties the whole trash after a second click, with exactly what is shown', async () => {
  entries = [entry(), entry({ id: 'f', kind: 'role', name: 'Poet' })]
  show()
  await userEvent.click(await screen.findByRole('button', { name: 'Empty trash' }))
  expect(requests).toEqual([])
  await userEvent.click(screen.getByRole('button', { name: 'Yes, delete all 2 forever' }))
  expect(requests).toEqual([['POST', '/api/trash/empty', JSON.stringify({ ids: ['e', 'f'] })]])
  expect(await screen.findByText(/The trash is empty/)).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Empty trash' })).toBeNull()
})
