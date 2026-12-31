// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { checkImport } from '../../src/server/importFile.ts'
import { EXAMPLE } from '../../src/shared/imports.ts'
import type { FoundFile, ImportState, RoleDetails } from '../../src/shared/imports.ts'
import type { Role, TowerState } from '../../src/shared/types.ts'
import { Tower } from '../../src/web/App.tsx'
import { towerState } from '../items.ts'
import { pick } from './pick.ts'

const ROLES = [
  { id: 'r1', name: 'researcher', description: 'Researches a topic', file: '/a', source: 'included' },
  { id: 'r2', name: 'price scout', description: 'Finds prices', file: '/b', source: 'own' },
  { id: 'r3', name: 'reviewer', description: 'Reviews', file: '/c', source: 'included' },
] as Role[]
const DETAILS: Record<string, RoleDetails> = {
  r1: { id: 'r1', name: 'researcher', description: 'Researches a topic', instructions: 'Give sources.', tools: ['Read'], print: 'p1', canChange: false, people: [], workflows: [], versions: [] },
  r2: { id: 'r2', name: 'price scout', description: 'Finds prices', instructions: 'Old text.', tools: ['Read'], print: 'p2', canChange: true, people: ['Marina'], workflows: ['Prices (ever-news)'], versions: [{ id: 1, at: '2026-12-01T10:00:00.000Z', name: 'price scout', description: 'First', instructions: 'First text.', tools: null }] },
}
const imports = (files: FoundFile[] = [], o: Partial<ImportState> = {}): ImportState => ({ dir: '/data/workflows', files, problem: null, ai: 'claude', ...o })
const found: FoundFile = { file: 'prices.md', hash: 'h1', name: 'Weekly market report', problem: null, state: 'new', workflow: null }
const reload = vi.fn(async () => {})
const show = (o: Partial<TowerState> = {}) => render(<Tower state={towerState({ roles: ROLES, imports: imports(), ...o })} connected reload={reload} />)
const click = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }))
let fetched: ReturnType<typeof vi.fn<(url: string, request?: RequestInit) => Promise<Response>>>
const sent = (url: string) => fetched.mock.calls.filter(([u]) => u === url).map(([, r]) => JSON.parse(String(r?.body ?? '{}')))
const card = () => screen.findByRole('listitem', { name: 'market researcher' })
const paste = async (text = EXAMPLE) => {
  await click('Workflows')
  await click('+ Import a workflow')
  fireEvent.change(screen.getByRole('textbox', { name: 'Text of the workflow' }), { target: { value: text } })
}
const choose = async (action: string) => pick(within(await card()).getByRole('combobox', { name: 'What to do with market researcher' }), action)

beforeEach(() => {
  localStorage.clear()
  reload.mockClear()
  fetched = vi.fn(async (url: string, request?: RequestInit) => {
    const body = request?.body ? JSON.parse(String(request.body)) as { text: string } : { text: '' }
    if (url === '/api/imports/check') return Response.json(checkImport(body.text))
    if (url === '/api/imports/review') return Response.json({ suggestions: ['Name the markets.'], by: 'claude' })
    if (url === '/api/roles/merge') return Response.json({ instructions: 'Both in one.', contradictions: ['One number or all?'], by: 'pi' })
    if (url === '/api/imports/files/prices.md') return Response.json({ text: EXAMPLE, before: EXAMPLE.replace('Weekly', 'Daily') })
    const id = /^\/api\/roles\/(\w+)\/details$/.exec(url)?.[1]
    if (id) return Response.json(DETAILS[id])
    return Response.json(url.includes('/helpers') ? [] : {})
  })
  vi.stubGlobal('fetch', fetched)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('shows files from the folder by themselves, also in an open window', async () => {
  const { rerender } = show()
  await click('Workflows')
  expect(screen.getByText('/data/workflows')).toBeTruthy()
  rerender(<Tower state={towerState({ roles: ROLES, imports: imports([found, { ...found, file: 'bad.md', name: null, problem: 'No steps' }]) })} connected reload={reload} />)
  expect(screen.getByRole('button', { name: /Weekly market report.*Found/ })).toBeTruthy()
  expect(screen.getByRole('button', { name: /bad\.md.*Must be fixed/ })).toBeTruthy()
})
it('suggests the similar role, saves nothing before the button, and then opens the steps', async () => {
  show({ imports: imports([found]) })
  await click('Workflows')
  await click(/Weekly market report/)
  expect(await within(await card()).findByText(/you already have “researcher”/)).toBeTruthy()
  expect(sent('/api/imports/roles')).toEqual([])
  await click('Check the steps')
  expect(await screen.findByRole('combobox', { name: 'Who does step 1' })).toBeTruthy()
  expect(sent('/api/imports/roles')).toEqual([])
  await click('Save')
  await waitFor(() => expect(sent('/api/imports/files/prices.md/used')).toMatchObject([{ hash: 'h1' }]))
})
it('names what must be fixed, and goes on once it is', async () => {
  show()
  await paste(EXAMPLE.replace('role: "reviewer"', 'role: "ghost"').replace('every task', 'sometimes'))
  const problems = await screen.findByRole('region', { name: 'Must be fixed' })
  expect(problems.textContent).toMatch(/sometimes[\s\S]*ghost/)
  fireEvent.change(screen.getByRole('textbox', { name: 'Text of the workflow' }), { target: { value: EXAMPLE } })
  expect(await card()).toBeTruthy()
  expect(screen.queryByRole('region', { name: 'Must be fixed' })).toBeNull()
})
it('creates a role after changes to its name and tools', async () => {
  show()
  await paste()
  await choose('Create new')
  const c = within(await card())
  fireEvent.change(c.getByRole('textbox', { name: 'Name' }), { target: { value: 'market scout' } })
  expect(c.queryByText(/can change files/)).toBeNull()
  await userEvent.click(c.getByRole('checkbox', { name: /^Bash/ }))
  expect(c.getByText(/can change files and run commands/)).toBeTruthy()
  await click('Save 1 role and check the steps')
  expect(sent('/api/imports/roles')).toMatchObject([{ create: [{ name: 'market scout', tools: ['Read', 'Grep', 'Glob', 'WebSearch', 'WebFetch', 'SendMessage', 'ListAgents', 'send_message', 'mcp__ever-tower__send_message', 'Bash'] }], replace: [] }])
})
it('replaces only own roles, and shows what changes and for whom', async () => {
  show()
  await paste()
  await choose('Replace one of my roles')
  const c = within(await card())
  await pick(c.getByRole('combobox', { name: 'Role for market researcher' }), 'price scout')
  expect(await c.findByText(/also changes it for Marina and the workflow Prices/)).toBeTruthy()
  expect(c.getByText(/− Old text\./)).toBeTruthy()
  await click('Save 1 role and check the steps')
  expect(sent('/api/imports/roles')).toMatchObject([{ create: [], replace: [{ id: 'r2', before: 'p2' }] }])
})
it('merges with AI only after a click, and shows contradictions', async () => {
  show()
  await paste()
  await choose('Merge with another role')
  const c = within(await card())
  const text = await c.findByRole('textbox', { name: 'Instructions' }) as HTMLTextAreaElement
  expect(text.value).toContain('Give sources.')
  expect(sent('/api/roles/merge')).toEqual([])
  await userEvent.click(c.getByRole('button', { name: 'Combine with AI' }))
  expect(await c.findByText('One number or all?')).toBeTruthy()
  expect(text.value).toBe('Both in one.')
  expect(c.queryByRole('radio')).toBeNull()
})
it('leaves a role out together with its steps', async () => {
  show()
  await paste()
  await choose('Leave out')
  const steps = await screen.findByRole('region', { name: 'Steps' })
  await waitFor(() => expect(within(steps).getAllByRole('listitem')).toHaveLength(2))
})
it('asks an AI for suggestions only after a click', async () => {
  show()
  await paste()
  await card()
  expect(sent('/api/imports/review')).toEqual([])
  await click('Ask an AI for suggestions')
  expect(await screen.findByText('Name the markets.')).toBeTruthy()
})
it('changes the instructions of an own role, and can bring back an earlier version', async () => {
  show()
  await click('Roles')
  await click(/^price scout/i)
  await click('Change instructions')
  const text = await screen.findByRole('textbox', { name: 'Instructions' }) as HTMLTextAreaElement
  expect(text.value).toBe('Old text.')
  await click('Put into the fields')
  expect(text.value).toBe('First text.')
  await click('Save')
  expect(sent('/api/imports/roles')).toMatchObject([{ create: [], replace: [{ id: 'r2', before: 'p2', instructions: 'First text.', tools: null }] }])
})
it('merges two existing roles, and offers to change only the own one', async () => {
  show({ rolesDir: '/me/roles' })
  await click('Roles')
  await click(/^researcher/i)
  expect(screen.queryByRole('button', { name: 'Change instructions' })).toBeNull()
  await click('Merge with another role')
  await pick(screen.getByRole('combobox', { name: 'With' }), 'price scout')
  await userEvent.click(await screen.findByRole('radio', { name: /My role “price scout”/ }))
  await click('Save')
  expect(sent('/api/imports/roles')).toMatchObject([{ create: [], replace: [{ id: 'r2', before: 'p2' }] }])
})
it('says that an open Copilot session doesn’t see a new role', async () => {
  const state = towerState({ roles: ROLES, imports: imports() })
  const worker = state.people.find((p) => p.repo === 'ever-news' && p.role === 'worker')!
  const flow = (role: string) => [{ id: 'w1', repo: 'ever-news', name: 'Prices', isDefault: true, steps: [{ id: 's1', role, task: 'T', when: { every: 1 }, then: 'next' as const, obstacle: null, last: null, isDue: true }] }]
  const people = state.people.map((p) => (p.id === worker.id ? { ...p, tool: 'copilot' as const } : p))
  const open = { roles: ROLES, people, states: [{ personId: worker.id, status: 'idle' as const, sessions: ['s'] }] }
  show({ ...open, workflows: flow('price scout') })
  await click('Workflows')
  expect(screen.getByText(/doesn’t see roles added after its session started/)).toBeTruthy()
  cleanup()
  show({ ...open, workflows: flow('researcher') })
  await click('Workflows')
  expect(screen.queryByText(/doesn’t see roles added/)).toBeNull()
})
