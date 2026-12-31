// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NewRole, Person, Place, RunningAgent, TowerState } from '../../src/shared/types.ts'
import { Tower } from '../../src/web/App.tsx'
import { toolObstacle, usualTool } from '../../src/web/CandidateTool.tsx'
import { testConfig } from '../config.ts'
import { towerState } from '../items.ts'
import { pick } from './pick.ts'

const place = (tool: Place['tool'], state: Place['state'] = 'ready'): Place => ({ tool, dir: `/${tool}`, state })
const all = [place('claude'), place('pi'), place('copilot')]
const file = { path: '/r.md', tools: ['Read'], instructions: 'Look it up.', print: 'v1' }
const inPi: NewRole[] = [{ name: 'worker', description: '', obstacle: null, tools: null }, { name: 'researcher', description: '', obstacle: null, tools: ['Read'], file }]
const session = (o: Partial<RunningAgent> = {}): RunningAgent => ({ sessionId: 'p1', name: 'news session', project: 'ever-news', path: '/news', status: 'idle', tool: 'pi', ...o })
const clara: Person = { id: 'c', repo: 'ever-news', role: 'researcher', added: true, candidate: true, tool: 'pi', name: 'Clara R News', photo: '/faces/clara.jpg' }
const fetched = vi.fn<(url: string, request?: RequestInit) => Promise<Response>>()
const page = (o: Partial<TowerState>) => <Tower state={towerState({ places: all, ...o })} connected reload={async () => {}} />
const dialog = () => within(screen.getByRole('dialog', { name: 'New candidate' }))
const open = async (o: Partial<TowerState> = {}) => {
  const view = render(page(o))
  await userEvent.click(screen.getByRole('button', { name: '+ New candidate' }))
  return { update: (next: Partial<TowerState>) => view.rerender(page({ ...o, ...next })) }
}
const start = () => dialog().getByRole<HTMLButtonElement>('button', { name: 'Start the conversation' })
const posted = () => fetched.mock.calls.filter(([, r]) => r?.method === 'POST').map(([url, r]) => [url, JSON.parse(String(r!.body)) as object])
let roles: NewRole[]

beforeEach(() => {
  localStorage.clear(); localStorage.setItem('suggestions', 'off')
  roles = inPi
  fetched.mockReset().mockImplementation(async (url, r) => {
    const { pathname, searchParams: q } = new URL(url, 'http://x')
    if (pathname === '/api/candidates/roles') return Response.json(roles)
    if (pathname === '/api/candidates/place') return Response.json(q.get('coordinator') ? { project: 'coordination', path: '/c', command: 'mkdir -p /c && cd /c && pi' } : q.get('folder') ? { project: 'shop', path: '/shop', command: 'cd /shop && pi' } : { project: 'ever-news', path: '/news', command: 'cd /news && pi' })
    if (pathname === '/api/folders') return Response.json({ dir: '/shop', problem: null, folders: [] })
    if (r?.method === 'POST' && pathname === '/api/candidates') return Response.json(clara, { status: 201 })
    return Response.json({})
  })
  vi.stubGlobal('fetch', fetched)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('where a candidate can work', () => {
  it('is the first tool that is ready', () => {
    expect(usualTool(all)).toBe('claude')
    expect(usualTool([place('claude', 'noProgram'), place('pi')])).toBe('pi')
    expect(usualTool([place('claude', 'noProgram')])).toBe('claude')
  })
  it('says what is missing for each', () => {
    expect(toolObstacle('claude', all)).toBeNull()
    expect(toolObstacle('claude', [place('claude', 'noProgram')])!.reason).toContain('isn’t installed')
    expect(toolObstacle('claude', [place('claude', 'noAnswer')])!.reason).toContain('doesn’t answer')
    for (const state of ['noAddOn', 'oldAddOn'] as const) expect(toolObstacle('pi', [place('pi', state)])!.ways[0]!.steps[0]!.command).toBe('npm run setup')
    for (const state of ['missing', 'noAnswer'] as const) expect(toolObstacle('pi', [place('pi', state)])!.ways).toHaveLength(1)
    expect(toolObstacle('pi', [])!.reason).toContain('doesn’t find pi')
    expect(toolObstacle('copilot', all)).not.toBeNull()
  })
})

describe('a candidate in pi', () => {
  it('waits for the session that the user opens, and starts there', async () => {
    const { update } = await open()
    await pick(dialog().getByLabelText('Project'), 'ever-news')
    await pick(dialog().getByLabelText('Works in'), 'pi, in your own terminal')
    expect(await dialog().findByText('cd /news && pi')).toBeTruthy()
    expect(dialog().getByText('Waiting for pi')).toBeTruthy()
    expect(start().disabled).toBe(true)
    update({ running: [session(), session({ sessionId: 'x', path: '/other' }), session({ sessionId: 'y', tool: 'copilot' })] })
    await waitFor(() => expect(start().disabled).toBe(false))
    expect(dialog().getByText('Look it up.')).toBeTruthy()
    await userEvent.click(start())
    expect(posted()).toMatchObject([['/api/candidates', { project: 'ever-news', tool: 'pi', sessionId: 'p1', print: 'v1', role: 'researcher' }]])
  })
  it('asks which one when several are open', async () => {
    await open({ running: [session(), session({ sessionId: 'p2', name: 'second' })] })
    await pick(dialog().getByLabelText('Project'), 'ever-news')
    await pick(dialog().getByLabelText('Works in'), 'pi, in your own terminal')
    await dialog().findByLabelText('pi session')
    expect(start().disabled).toBe(true)
    await pick(dialog().getByLabelText('pi session'), 'second, p2')
    await waitFor(() => expect(start().disabled).toBe(false))
  })
  it('shows a role that has changed before it is used', async () => {
    await open({ running: [session()] })
    await pick(dialog().getByLabelText('Works in'), 'pi, in your own terminal')
    await waitFor(() => expect(start().disabled).toBe(false))
    const usual = fetched.getMockImplementation()!
    fetched.mockImplementation(async (url, r) => (r?.method === 'POST' ? Response.json({ message: 'The file has changed' }, { status: 409 }) : usual(url, r)))
    roles = [{ ...inPi[1]!, file: { ...file, print: 'v2', instructions: 'New text.' } }]
    await userEvent.click(start())
    await userEvent.click(await dialog().findByRole('button', { name: 'Show the new version' }))
    expect(dialog().getByText('New text.')).toBeTruthy()
    await waitFor(() => expect(start().disabled).toBe(false))
  })
  it('a coordinator gets a folder of its own', async () => {
    roles = [...inPi, { name: 'coordinator', description: '', obstacle: null, tools: ['Read'] }]
    await open()
    await pick(dialog().getByLabelText('Works in'), 'pi, in your own terminal')
    await waitFor(() => expect(dialog().getByLabelText('Role').textContent).toBe('researcher'))
    await pick(dialog().getByLabelText('Role'), 'coordinator')
    expect(await dialog().findByText('mkdir -p /c && cd /c && pi')).toBeTruthy()
  })
})

it('the button is there without any project, and any folder can be chosen', async () => {
  await open({ projects: [] })
  await pick(dialog().getByLabelText('Project'), 'Another folder…')
  await userEvent.click(await dialog().findByRole('button', { name: 'Use this folder' }))
  await waitFor(() => expect(dialog().getByLabelText('Project').textContent).toContain('shop'))
  await waitFor(() => expect(start().disabled).toBe(false))
  await userEvent.click(start())
  expect(posted()).toMatchObject([['/api/candidates', { project: 'shop', folder: '/shop' }]])
})
it('says why a tool isn’t possible', async () => {
  await open({ places: [place('claude', 'noProgram'), place('pi', 'noAddOn')] })
  expect(dialog().getByText(/isn’t installed/)).toBeTruthy()
  await pick(dialog().getByLabelText('Works in'), 'pi')
  expect(dialog().getByText('npm run setup')).toBeTruthy()
  expect(start().disabled).toBe(true)
})
it('before someone in pi is employed or not, the page says what that means', async () => {
  const chat = { id: 'chat-c', name: 'Clara R News', members: ['c'], updates: 'none' as const }
  render(page({ people: [...testConfig.people, clara], conversations: [...towerState({}).conversations, chat], states: [{ personId: 'c', status: 'idle', sessions: ['s'], consoles: [{ name: 's', status: 'idle', attachId: null, sessionId: 'p1', tool: 'pi' }] }] }))
  await userEvent.click(within(screen.getByRole('region', { name: 'Candidates' })).getByRole('button', { name: /^Clara R News/ }))
  await userEvent.click(screen.getByRole('button', { name: 'Don’t employ' }))
  expect(within(screen.getByRole('dialog')).getByText('/quit')).toBeTruthy()
  await userEvent.click(screen.getByRole('button', { name: 'Keep talking' }))
  await userEvent.click(screen.getByRole('button', { name: 'Employ…' }))
  const window = within(screen.getByRole('dialog', { name: 'Employ Clara R News' }))
  expect(window.getByText(/doesn’t ask before it acts/)).toBeTruthy()
  await window.findByText('Look it up.')
  await userEvent.type(window.getByLabelText('Assignment'), 'Go')
  await userEvent.click(window.getByRole('button', { name: 'Employ' }))
  expect(posted().at(-1)).toMatchObject(['/api/candidates/c/employ', { print: 'v1', assignment: { text: 'Go' } }])
})
