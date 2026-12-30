// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Tool } from '../../src/shared/tools.ts'
import type { Place, TowerState } from '../../src/shared/types.ts'
import { Tower } from '../../src/web/App.tsx'
import { testConfig } from '../config.ts'
import { towerState } from '../items.ts'
import { pick } from './pick.ts'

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
  await pick(screen.getByLabelText('Role'), 'reviewer')
  expect(sent(0)).toEqual(['PATCH', '/api/people/leo', { role: 'reviewer' }])
})
it('writes instructions for a new role, and says where own roles are saved', async () => {
  show({ rolesDir: '/me/roles', roles: [{ id: 'worker', name: 'worker', description: '' }, { id: 'w', name: 'writer', description: 'Writes.', file: '/app/tower-writer.md', source: 'included', needsSetup: true }, { id: 'p', name: 'pilot', description: '', file: null }] })
  await click('Roles')
  expect(dialog().getByText('/me/roles')).toBeTruthy()
  await userEvent.click(dialog().getByRole('button', { name: 'writer' }))
  expect(details().getByText('Comes with EverTower.')).toBeTruthy()
  expect(details().getByText('npm run setup')).toBeTruthy()
  await userEvent.click(dialog().getByRole('button', { name: 'pilot' }))
  await userEvent.click(details().getByRole('button', { name: 'Write instructions' }))
  await userEvent.type(details().getByLabelText('Instructions'), 'Fly.')
  await pick(details().getByLabelText('May'), 'Read files')
  await userEvent.click(details().getByRole('button', { name: 'Save' }))
  expect(sent(0)).toEqual(['PATCH', '/api/roles/p', { name: 'pilot', description: '', instructions: 'Fly.', access: 'read' }])
})
it('lets the user choose the folder for own roles by clicking', async () => {
  fetched.mockImplementation(async (url) => Response.json(url.startsWith('/api/folders') ? { dir: '/me/roles', problem: null, folders: [] } : { restarts: true }))
  show({ rolesDir: '/me/roles' })
  await click('Roles')
  await userEvent.click(dialog().getByRole('button', { name: 'Change folder' }))
  await dialog().findByText('No folders in here')
  await userEvent.click(dialog().getByRole('button', { name: 'Use this folder' }))
  expect(await dialog().findByText(/EverTower restarts.*npm run setup/)).toBeTruthy()
  expect(fetched.mock.lastCall![0]).toBe('/api/places')
  expect(JSON.parse(String(fetched.mock.lastCall![1].body))).toEqual({ tool: 'roles', dir: '/me/roles' })
})
const included = { id: 'w', name: 'writer', description: 'Writes.', file: '/app/tower-writer.md', source: 'included', needsSetup: true } as const
const place = (tool: Tool, state: Place['state']): Place => ({ tool, dir: `/me/.${tool}`, state })
const foot = (name: string) => dialog().getByRole('button', { name }).textContent
const tools = () => within(details().getByRole('heading', { name: 'Agents on this computer' }).parentElement!).getAllByRole('listitem').map((l) => l.textContent)
it('counts a role as ready with any tool that can have it, and doesn’t ask for a setup that wouldn’t help', async () => {
  show({ roles: [{ ...included, copilot: { state: 'no', note: 'It lacks SendMessage.' } }], places: [place('claude', 'noProgram'), place('pi', 'ready'), place('copilot', 'ready')] })
  await click('Roles')
  expect(foot('writer')).toContain('Ready')
  expect(tools()).toEqual(['pi: ready', 'GitHub Copilot: not possibleIt lacks SendMessage.'])
  expect(details().queryByText(/Claude Code|npm run setup/)).toBeNull()
})
it('says for every tool what is missing, and what is in the way of the setup', async () => {
  show({ roles: [{ ...included, setupProblem: 'There is no folder /me/.claude' }], places: [place('claude', 'ready'), place('pi', 'oldAddOn')] })
  await click('Roles')
  expect(foot('writer')).toContain('Needs setup')
  expect(tools()).toEqual(['Claude Code: needs the setup once', 'pi: needs the setup once'])
  expect(details().getByText(/There is no folder \/me\/\.claude/)).toBeTruthy()
  expect(details().getAllByText('npm run setup')).toHaveLength(1)
})
it('counts a role as ready in Copilot, once the links and the add-on are there', async () => {
  const only = (state: 'ready' | 'setup', addOn: Place['state']) => { cleanup(); show({ roles: [{ ...included, copilot: { state } }], places: [place('claude', 'missing'), place('copilot', addOn)] }) }
  only('ready', 'ready')
  await click('Roles')
  expect(foot('writer')).toContain('Ready')
  for (const [state, addOn] of [['setup', 'ready'], ['ready', 'oldAddOn']] as const) {
    only(state, addOn)
    await click('Roles')
    expect(foot('writer')).toContain('Needs setup')
  }
})
it('doesn’t call a role ready where no tool can have it', async () => {
  show({ roles: [included], places: [place('claude', 'missing'), place('copilot', 'ready')] })
  await click('Roles')
  expect(foot('writer')).toContain('No agent for it here')
  cleanup()
  show({ roles: [included], places: [place('claude', 'missing')] })
  await click('Roles')
  expect(details().getByText(/No program for agents was found/)).toBeTruthy()
})
