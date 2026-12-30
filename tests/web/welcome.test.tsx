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
it('lets the user choose another folder', async () => {
  const answers = [new Response(JSON.stringify({ message: 'There is no folder /x' }), { status: 400 }), new Response(JSON.stringify({ restarts: true }))]
  const fetcher = vi.fn(async (..._: unknown[]) => answers.shift()!)
  vi.stubGlobal('fetch', fetcher)
  show({ places: [{ tool: 'pi', dir: '/h/.pi', state: 'missing' }] })
  fireEvent.click(screen.getByRole('button', { name: 'Change the folder of pi' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Folder of pi' }), { target: { value: '/x' } })
  fireEvent.click(screen.getByRole('button', { name: 'Use this folder' }))
  expect((await screen.findByRole('alert')).textContent).toBe('There is no folder /x')
  fireEvent.click(screen.getByRole('button', { name: 'Use this folder' }))
  expect(await screen.findByText(/EverTower restarts and looks there/)).toBeTruthy()
  expect(fetcher.mock.lastCall).toEqual(['/api/places', expect.objectContaining({ method: 'PUT', body: JSON.stringify({ tool: 'pi', dir: '/x' }) })])
})
