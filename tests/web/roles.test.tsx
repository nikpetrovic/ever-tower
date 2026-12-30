// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { TowerState } from '../../src/shared/types.ts'
import { Tower } from '../../src/web/App.tsx'
import { testConfig } from '../config.ts'
import { towerState } from '../items.ts'

const reload = vi.fn(async () => {})
const show = (o: Partial<TowerState> = {}) => render(<Tower state={towerState(o)} connected reload={reload} />)
const click = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }))
const dialog = () => within(screen.getByRole('dialog'))
let fetched: ReturnType<typeof vi.fn<(url: string, request: RequestInit) => Promise<Response>>>
const sent = (n: number) => [fetched.mock.calls[n]![1].method, fetched.mock.calls[n]![0], JSON.parse(String(fetched.mock.calls[n]![1].body ?? null))]
beforeEach(() => {
  localStorage.clear()
  reload.mockClear()
  fetched = vi.fn(async () => Response.json({}))
  vi.stubGlobal('fetch', fetched)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const details = () => within(dialog().getByRole('region', { name: 'Chosen role' }))
const cards = () => dialog().queryAllByRole('button').filter((b) => b.hasAttribute('aria-pressed')).map((b) => b.getAttribute('aria-label'))
it('shows the roles in groups, and everything about the chosen one', async () => {
  show()
  await click('Roles')
  expect(dialog().getAllByRole('region').map((r) => r.getAttribute('aria-label'))).toEqual(['Build and coordinate', 'Research and write', 'Review and check', 'Chosen role'])
  expect(details().getByRole('heading', { name: 'worker' })).toBeTruthy()
  expect(details().getAllByRole('listitem').map((l) => l.textContent!.trim())).toEqual(['Alex W Admin', 'Sam W News'])
  expect(details().queryByRole('button', { name: /Delete/ })).toBeNull()
  await userEvent.click(dialog().getByRole('button', { name: 'writer' }))
  expect(details().getByRole('heading', { name: 'writer' })).toBeTruthy()
  expect(details().getByText('Nobody yet')).toBeTruthy()
})
it('finds roles by name, task and person', async () => {
  show()
  await click('Roles')
  const search = dialog().getByRole('searchbox', { name: 'Search roles' })
  await userEvent.type(search, 'audit secur')
  expect(cards()).toEqual(['security auditor'])
  expect(details().getByRole('heading', { name: 'security auditor' })).toBeTruthy()
  await userEvent.clear(search)
  await userEvent.type(search, 'sam')
  expect(cards()).toContain('worker')
  await userEvent.clear(search)
  await userEvent.type(search, 'xyz')
  expect(dialog().getByText('No role matches “xyz”.')).toBeTruthy()
})
it('adds, changes and deletes a role', async () => {
  show()
  await click('Roles')
  await userEvent.click(dialog().getByRole('button', { name: '+ New role' }))
  await userEvent.type(dialog().getByLabelText('Name'), 'editor')
  await userEvent.type(dialog().getByLabelText('Description'), 'Corrects texts.')
  await userEvent.click(dialog().getByRole('button', { name: 'Save' }))
  expect(sent(0)).toEqual(['POST', '/api/roles', { name: 'editor', description: 'Corrects texts.' }])
  expect(reload).toHaveBeenCalled()
  await userEvent.click(dialog().getByRole('button', { name: 'writer' }))
  await userEvent.click(dialog().getByRole('button', { name: 'Edit writer' }))
  await userEvent.type(dialog().getByLabelText('Description'), ' Fast.')
  await userEvent.click(dialog().getByRole('button', { name: 'Save' }))
  expect(sent(1)).toEqual(['PATCH', '/api/roles/writer', { name: 'writer', description: expect.stringMatching(/ Fast\.$/) }])
  await userEvent.click(dialog().getByRole('button', { name: 'liaison' }))
  await userEvent.click(dialog().getByRole('button', { name: 'Edit liaison' }))
  expect(dialog().getByLabelText<HTMLInputElement>('Name').disabled).toBe(true)
  await userEvent.click(dialog().getByRole('button', { name: 'Cancel' }))
  fetched.mockImplementation(async () => Response.json({ message: 'Emma Book has this role' }, { status: 409 }))
  await userEvent.click(dialog().getByRole('button', { name: 'writer' }))
  await userEvent.click(dialog().getByRole('button', { name: 'Delete writer' }))
  expect(dialog().getByRole('alert').textContent).toBe('Emma Book has this role')
})
it('says which roles have no instructions, so that nobody can get them', async () => {
  show({ roles: [{ id: 'worker', name: 'worker', description: 'Builds.' }, { id: 'r', name: 'researcher', description: 'Finds.', file: '/me/agents/researcher.md' }, { id: 's', name: 'security auditor', description: 'Checks.', file: null }] })
  await click('Roles')
  expect(details().getByText(/needs no instructions/)).toBeTruthy()
  expect(dialog().getAllByText('Needs instructions')).toHaveLength(1)
  await userEvent.click(dialog().getByRole('button', { name: 'researcher' }))
  expect(details().getByText('/me/agents/researcher.md')).toBeTruthy()
  await userEvent.click(dialog().getByRole('button', { name: 'security auditor' }))
  expect(details().getByText(/nobody can get this role\. Create ~\/\.claude\/agents\/security-auditor\.md/)).toBeTruthy()
})
it('shows the description in the profile, and changes the role of someone you added', async () => {
  const leo = { id: 'leo', repo: 'book', role: 'writer', name: 'Leo W Book', photo: '/faces/leo.jpg', added: true as const }
  show({ people: [...testConfig.people, leo] })
  await click(/^Sam W News/)
  expect(screen.getByText(/^Builds/)).toBeTruthy()
  await click('Edit profile')
  expect(screen.queryByLabelText('Role')).toBeNull()
  await click(/^Leo W Book/)
  await click('Edit profile')
  await userEvent.selectOptions(screen.getByLabelText('Role'), 'reviewer')
  expect(sent(0)).toEqual(['PATCH', '/api/people/leo', { role: 'reviewer' }])
})
