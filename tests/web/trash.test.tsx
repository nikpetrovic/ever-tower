// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { TrashEntry } from '../../src/shared/trash.ts'
import { TrashDialog } from '../../src/web/TrashDialog.tsx'

const ago = (days: number) => new Date(Date.now() - days * 24 * 60 * 60_000).toISOString()
const entry = (o: Partial<TrashEntry> = {}): TrashEntry => ({ id: 'e', kind: 'task', name: 'Export', project: 'ever-news', at: ago(2), ...o })
let entries: TrashEntry[], problem: string | null
const calls = vi.fn(async (_url: string, init?: { method: string }) => {
  if (!init) return Response.json(entries)
  if (problem) return Response.json({ message: problem }, { status: 409 })
  entries = []
  return new Response(null, { status: 204 })
})
const onSaved = vi.fn(async () => {})
const show = () => render(<TrashDialog onClose={() => {}} onSaved={onSaved} />)
beforeEach(() => { calls.mockClear(); onSaved.mockClear(); problem = null; entries = [entry()]; vi.stubGlobal('fetch', calls) })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('shows what was deleted, and how long it can still be restored', async () => {
  entries = [entry(), entry({ id: 'f', kind: 'conversation', name: 'Exports', project: undefined, at: ago(6.5) })]
  show()
  const [a, b] = await screen.findAllByRole('listitem')
  expect(a!.textContent).toContain('Task in ever-news')
  expect(a!.textContent).toContain('5 days left')
  expect(b!.textContent).toContain('Conversation')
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
