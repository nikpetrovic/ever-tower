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

it('lists every role with its description and its people', async () => {
  show()
  await click('Roles')
  const worker = dialog().getAllByRole('listitem')[0]!
  expect(worker.textContent).toMatch(/^workerAlex W Admin, Sam W News.*Builds/)
  expect(within(worker).queryByRole('button', { name: /Delete/ })).toBeNull()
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
  await userEvent.click(dialog().getByRole('button', { name: 'Edit writer' }))
  await userEvent.type(dialog().getByLabelText('Description'), ' Fast.')
  await userEvent.click(dialog().getByRole('button', { name: 'Save' }))
  expect(sent(1)).toEqual(['PATCH', '/api/roles/writer', { name: 'writer', description: expect.stringMatching(/ Fast\.$/) }])
  await userEvent.click(dialog().getByRole('button', { name: 'Edit liaison' }))
  expect(dialog().getByLabelText<HTMLInputElement>('Name').disabled).toBe(true)
  await userEvent.click(dialog().getByRole('button', { name: 'Cancel' }))
  fetched.mockImplementation(async () => Response.json({ message: 'Emma Book has this role' }, { status: 409 }))
  await userEvent.click(dialog().getByRole('button', { name: 'Delete writer' }))
  expect(dialog().getByRole('alert').textContent).toBe('Emma Book has this role')
})
it('says which roles have no instructions, so that nobody can get them', async () => {
  show({ roles: [{ id: 'worker', name: 'worker', description: 'Builds.' }, { id: 'r', name: 'researcher', description: 'Finds.', file: '/me/agents/researcher.md' }, { id: 's', name: 'security auditor', description: 'Checks.', file: null }] })
  await click('Roles')
  const rows = dialog().getAllByRole('listitem').map((l) => l.textContent)
  expect(rows[0]).toMatch(/needs no instructions/)
  expect(rows[1]).toMatch(/Instructions: \/me\/agents\/researcher\.md/)
  expect(rows[2]).toMatch(/nobody can get this role\. Create ~\/\.claude\/agents\/security-auditor\.md/)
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
