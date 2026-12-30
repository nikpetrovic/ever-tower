// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Tower } from '../../src/web/App.tsx'
import { towerState } from '../items.ts'
import type { RunningAgent, TowerState } from '../../src/shared/types.ts'

const running: RunningAgent[] = [
  { sessionId: 's1', name: 'Fix login', project: 'shop', path: '/x/shop', status: 'working' },
  { sessionId: 's2', name: 'Ideas', project: 'blog', path: '/x/blog', status: 'idle', tool: 'pi' },
]
const show = (o: Partial<TowerState>) => render(<Tower state={towerState({ people: [], states: [], ...o })} connected reload={async () => {}} />)
beforeEach(() => { localStorage.clear(); vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {}))) })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('offers the sessions that are open on this computer when there is nobody yet', () => {
  show({ running })
  const list = within(screen.getByRole('list', { name: 'Open sessions' }))
  expect(list.getAllByRole('listitem').map((l) => l.textContent)).toEqual([expect.stringContaining('shop'), expect.stringContaining('pi')])
  fireEvent.click(list.getByRole('button', { name: 'Connect Fix login' }))
  expect(screen.getByRole('dialog')).toBeTruthy()
})
it('says how to begin when no agent is running', () => {
  show({})
  expect(screen.getByRole('heading', { name: 'Welcome to EverTower' })).toBeTruthy()
  expect(screen.getByText(/doesn’t see an open session yet/)).toBeTruthy()
})
it('shows no groups of people who aren’t here', () => {
  show({})
  expect(screen.queryByRole('button', { name: 'Liaisons' })).toBeNull()
  cleanup()
  render(<Tower state={towerState()} connected reload={async () => {}} />)
  expect(screen.getByRole('button', { name: 'Liaisons' })).toBeTruthy()
  expect(screen.queryByRole('heading', { name: 'Welcome to EverTower' })).toBeNull()
})

it('says for every tool where it looks and what is missing', () => {
  show({ places: [{ tool: 'claude', dir: '/h/.claude', state: 'noProgram' }, { tool: 'pi', dir: '/h/.pi', state: 'noAddOn', unreached: true }, { tool: 'copilot', dir: '/h/.copilot', state: 'ready', unreached: true }] })
  const row = (name: string) => screen.getByRole('listitem', { name })
  expect(row('Claude Code').textContent).toMatch(/isn’t installed.*Looks in \/h\/.claude/)
  expect(row('pi').textContent).toMatch(/pi is running, but.*npm run setup/)
  expect(row('GitHub Copilot').textContent).toContain('restart Copilot')
  expect(screen.getByRole('button', { name: /Agents on this computer.*pi and GitHub Copilot: setup needed/ })).toBeTruthy()
})
it('lets the user click through folders to another one', async () => {
  const lists: Record<string, object> = {
    '/h': { dir: '/h', problem: 'Not the folder of pi', folders: [{ name: 'mine', fits: true }, { name: 'work', fits: false }] },
    '/h/mine': { dir: '/h/mine', problem: null, folders: [] },
  }
  const fetcher = vi.fn(async (url: string, _?: RequestInit) => new Response(JSON.stringify(url.startsWith('/api/folders') ? lists[new URLSearchParams(url.split('?')[1]).get('dir')!] : { restarts: true })))
  vi.stubGlobal('fetch', fetcher)
  show({ places: [{ tool: 'pi', dir: '/h/.pi', state: 'missing' }] })
  fireEvent.click(screen.getByRole('button', { name: 'Change the folder of pi' }))
  const use = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Use this folder' })
  expect(await screen.findByText('Not the folder of pi')).toBeTruthy()
  expect(use().disabled).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: /mine.*pi is here/ }))
  await screen.findByText('No folders in here')
  fireEvent.click(screen.getByRole('button', { name: 'h' }))
  fireEvent.click(await screen.findByRole('button', { name: /mine.*pi is here/ }))
  await screen.findByText('No folders in here')
  fireEvent.click(use())
  expect(await screen.findByText(/EverTower restarts and looks there/)).toBeTruthy()
  expect(fetcher.mock.lastCall).toEqual(['/api/places', expect.objectContaining({ method: 'PUT', body: JSON.stringify({ tool: 'pi', dir: '/h/mine' }) })])
})
it('shows the folder that was clicked last, also when its answer comes first', async () => {
  const waiting: Record<string, (r: Response) => void> = {}
  const list = (dir: string, names: string[]) => new Response(JSON.stringify({ dir, problem: null, folders: names.map((name) => ({ name, fits: false })) }))
  vi.stubGlobal('fetch', vi.fn((url: string) => new Promise<Response>((done) => { waiting[new URLSearchParams(url.split('?')[1]).get('dir')!] = done })))
  show({ places: [{ tool: 'pi', dir: '/h/.pi', state: 'missing' }] })
  fireEvent.click(screen.getByRole('button', { name: 'Change the folder of pi' }))
  waiting['/h']!(list('/h', ['slow', 'fast']))
  fireEvent.click(await screen.findByRole('button', { name: /slow/ }))
  fireEvent.click(screen.getByRole('button', { name: /fast/ }))
  waiting['/h/fast']!(list('/h/fast', ['right']))
  await screen.findByText('right')
  waiting['/h/slow']!(list('/h/slow', ['wrong']))
  await new Promise((r) => setTimeout(r, 20))
  expect(screen.queryByText('wrong')).toBeNull()
})
it('says when a folder can’t be opened', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ message: 'EverTower isn’t allowed to open /h' }), { status: 400 })))
  show({ places: [{ tool: 'pi', dir: '/h/.pi', state: 'missing' }] })
  fireEvent.click(screen.getByRole('button', { name: 'Change the folder of pi' }))
  expect((await screen.findByRole('alert')).textContent).toContain('isn’t allowed')
})
