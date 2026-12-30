// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { GroupState } from '../../src/shared/groups.ts'
import { GroupsDialog } from '../../src/web/GroupsDialog.tsx'

const API: GroupState = { id: 'g', name: 'API', projects: ['admin', 'news'], at: '2026-12-30T10:00:00.000Z', agreement: null, folder: '/data/groups/g', paths: { admin: '/x/admin', news: '/x/news' } }
const calls = vi.fn(async (_url: string, _init?: { method: string; body?: string }) => new Response(null, { status: 204 }))
const onLiaison = vi.fn()
const show = (groups: GroupState[], projects = ['admin', 'news']) => render(<GroupsDialog groups={groups} projects={projects} people={[]} onClose={() => {}} onSaved={async () => {}} onLiaison={onLiaison} onPerson={() => {}} />)
const click = (name: string) => userEvent.click(screen.getByRole('button', { name }))
beforeEach(() => { calls.mockClear(); onLiaison.mockClear(); vi.stubGlobal('fetch', calls) })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('connects two projects, and suggests a name', async () => {
  show([])
  await click('+ Connect projects')
  await userEvent.click(screen.getByLabelText('admin'))
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save' }).disabled).toBe(true)
  await userEvent.click(screen.getByLabelText('news'))
  await click('Save')
  expect(JSON.parse(calls.mock.calls[0]![1]!.body!)).toEqual({ name: 'admin and news', projects: ['admin', 'news'] })
})
it('adds a shared liaison only on a click, and shows the agreement', async () => {
  show([{ ...API, agreement: { text: 'The name is in displayName.', at: '2026-12-30T12:00:00.000Z' } }])
  expect(screen.getByText('The name is in displayName.')).toBeTruthy()
  await click('Add shared liaison')
  expect(onLiaison).toHaveBeenCalledWith(expect.objectContaining({ id: 'g' }))
})
it('says why a group can’t be deleted', async () => {
  calls.mockResolvedValueOnce(new Response(JSON.stringify({ message: 'Vera is still the shared liaison.' }), { status: 409 }))
  show([API])
  await click('Delete')
  expect((await screen.findByRole('alert')).textContent).toContain('Vera')
})
it('needs two projects', () => {
  show([], ['admin'])
  expect(screen.queryByRole('button', { name: '+ Connect projects' })).toBeNull()
})
