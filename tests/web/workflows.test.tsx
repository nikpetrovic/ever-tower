// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { HelperRole, PersonState, StepState, TowerState, WorkflowState } from '../../src/shared/types.ts'
import { Tower } from '../../src/web/App.tsx'
import { towerState } from '../items.ts'
import { pick } from './pick.ts'

const reload = vi.fn(async () => {})
const show = (o: Partial<TowerState> = {}) => render(<Tower state={towerState(o)} connected reload={reload} />)
const click = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }))
const step = (role: string, o: Partial<StepState> = {}): StepState => ({ id: `s-${role}`, role, task: `Do ${role}.`, when: { every: 1 }, then: role === 'worker' ? 'next' : 'worker', obstacle: null, last: null, isDue: true, ...o })
const flow = (steps: StepState[], o: Partial<WorkflowState> = {}): WorkflowState => ({ id: 'w1', repo: 'ever-news', name: 'Software', isDefault: true, steps, ...o })
const awake: PersonState[] = [{ personId: 'news-worker', status: 'idle', sessions: ['sam'] }]
const HELPERS: HelperRole[] = [{ name: 'tester', obstacle: null, print: 'new tester', text: 'Be careful.' }, { name: 'reviewer', obstacle: null, print: 'new reviewer', text: 'Be careful.' }, { name: 'writer', obstacle: { reason: 'Run the setup first.', ways: [] }, print: 'new writer', text: 'Be careful.' }]
let fetched: ReturnType<typeof vi.fn<(url: string, request?: RequestInit) => Promise<Response>>>
const requests = (method: string) => fetched.mock.calls.filter(([, r]) => r?.method === method).map(([url, r]) => ({ url, body: r!.body ? JSON.parse(String(r!.body)) : null }))
beforeEach(() => {
  localStorage.clear()
  reload.mockClear()
  fetched = vi.fn(async (url: string) => Response.json(url.includes('/helpers') ? HELPERS : {}))
  vi.stubGlobal('fetch', fetched)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('starts with nothing in a project, and says that its worker works alone', async () => {
  show()
  await click('Workflows')
  expect(screen.getByRole('heading', { name: 'ever-admin has no workflow' })).toBeTruthy()
  expect(screen.getByText(/Its worker works alone/)).toBeTruthy()
  expect(requests('PUT')).toEqual([])
})
it('builds a workflow from a template, with other steps, times and results', async () => {
  show()
  await click('Workflows')
  await click(/^Data to document/)
  await userEvent.click(screen.getByRole('button', { name: 'Remove step 1' }))
  await click('+ Add step')
  await pick(screen.getByRole('combobox', { name: 'Who does step 2' }), 'reviewer')
  await userEvent.type(screen.getByRole('textbox', { name: 'Task of step 2' }), 'Check the facts.')
  await pick(screen.getByRole('combobox', { name: 'When step 2 is done' }), 'Every few tasks')
  await pick(screen.getByRole('combobox', { name: 'Result of step 2' }), 'Comes to me first')
  await click('Move step 2 up')
  await click('Save')
  const [{ url, body }] = requests('PUT') as [{ url: string; body: WorkflowState }]
  expect(url).toMatch(/^\/api\/workflows\/[0-9a-f-]{36}$/)
  expect(body).toMatchObject({ repo: 'ever-admin', name: 'Data to document', steps: [{ role: 'reviewer', task: 'Check the facts.', when: { every: 3 }, then: 'you' }, { role: 'worker', then: 'next' }] })
  expect(reload).toHaveBeenCalled()
})
it('marks a role that can’t be a helper yet, and says why when it is chosen', async () => {
  show()
  await click('Workflows')
  await click(/^Empty/)
  await pick(screen.getByRole('combobox', { name: 'Who does step 1' }), 'writer')
  expect(screen.getByText('Run the setup first.')).toBeTruthy()
})
it('shows why something can’t be saved, and keeps the text', async () => {
  show()
  await click('Workflows')
  await click(/^Empty/)
  fetched.mockResolvedValueOnce(Response.json({ message: 'Please enter a name' }, { status: 400 }))
  await click('Save')
  expect(screen.getByRole('alert').textContent).toBe('Please enter a name')
  expect(screen.getByRole('textbox', { name: 'Task of step 1' })).toHaveProperty('value', 'Do the task.')
})
it('shows each step with what its role may do, and what is in the way', async () => {
  show({ workflows: [flow([step('worker'), step('tester', { tools: ['Read', 'Bash'], file: '/r/tester.md' }), step('reviewer', { when: 'daily', then: 'you', isDue: false, last: '2026-12-30T10:00:00Z', tools: ['Read'], file: '/r/reviewer.md' }), step('writer', { obstacle: { reason: 'Broken.', ways: [] } })])] })
  await click('Workflows')
  const steps = within(screen.getByRole('region', { name: 'Chosen workflow' })).getAllByRole('listitem').map((l) => l.textContent)
  expect(steps[1]).toMatch(/Every task.*Hasn’t run yet\. Due with the next task.*With Bash, only its instructions/)
  expect(steps[2]).toMatch(/Once a day.*Comes to me first\. Last run 30 Dec 2026.*May only use Read/)
  expect(steps[3]).toContain('Broken.')
})
it('asks the worker to run one helper or all that work', async () => {
  show({ states: awake, workflows: [flow([step('worker'), step('tester'), step('reviewer'), step('writer', { obstacle: { reason: 'Broken.', ways: [] } })])] })
  await click('Workflows')
  await userEvent.click(within(screen.getByRole('region', { name: 'Run helpers' })).getByRole('button', { name: 'tester' }))
  await click('Run all')
  const texts = requests('POST').map((r) => r.body)
  expect(texts[0]).toMatchObject({ to: [{ personId: 'news-worker', session: 'sam' }], text: 'Run these helpers of the workflow “Software” now, on what has changed most recently: step 2 (tester). Only these.' })
  expect(texts[1].text).toContain('step 2 (tester) and step 3 (reviewer)')
  expect(within(screen.getByRole('region', { name: 'Run helpers' })).getByRole('status').textContent).toMatch(/has the request/)
})
it('has no run buttons while the worker is away', async () => {
  show({ states: [{ personId: 'news-worker', status: 'offline', sessions: [] }], workflows: [flow([step('worker'), step('tester')])] })
  await click('Workflows')
  expect(screen.getByText(/isn’t running/)).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Run all' })).toBeNull()
})
it('copies a workflow to another project with ids of its own, changes and deletes it', async () => {
  show({ workflows: [flow([step('worker')])] })
  await click('Workflows')
  await pick(screen.getByRole('combobox', { name: 'Copy to another project' }), 'ever-admin')
  await click('Save')
  const copy = requests('PUT')[0]!
  expect(copy.body).toMatchObject({ repo: 'ever-admin', name: 'Software', steps: [{ role: 'worker' }] })
  expect([copy.url.endsWith('/w1'), copy.body.steps[0].id]).toEqual([false, expect.not.stringMatching('s-worker')])
  await userEvent.click(within(screen.getByRole('navigation', { name: 'Projects' })).getByRole('button', { name: /^Software/ }))
  await click('Edit')
  await click('Save')
  expect(requests('PUT')[1]).toMatchObject({ url: '/api/workflows/w1', body: { steps: [{ id: 's-worker', role: 'worker' }] } })
  await click('Delete')
  expect(requests('DELETE').map((r) => r.url)).toEqual(['/api/workflows/w1'])
})
it('shows changed instructions, and uses them only after a click', async () => {
  show({ workflows: [flow([step('worker'), step('tester', { print: 'old' }), step('reviewer', { print: 'new reviewer' })])] })
  await click('Workflows')
  await click('Edit')
  expect(await screen.findByText(/instructions of the tester have changed/)).toBeTruthy()
  expect(screen.getByText('Be careful.')).toBeTruthy()
  await click('Save')
  await click('Edit')
  await userEvent.click(await screen.findByRole('button', { name: 'Accept the new instructions' }))
  await click('Save')
  expect(requests('PUT').map((r) => r.body.steps.map((s: StepState) => s.print))).toEqual([[undefined, 'old', 'new reviewer'], [undefined, 'new tester', 'new reviewer']])
})
