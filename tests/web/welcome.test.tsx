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
  expect(screen.getByText(/No agent is running/)).toBeTruthy()
})
it('shows no groups of people who aren’t here', () => {
  show({})
  expect(screen.queryByRole('button', { name: 'Liaisons' })).toBeNull()
  cleanup()
  render(<Tower state={towerState()} connected reload={async () => {}} />)
  expect(screen.getByRole('button', { name: 'Liaisons' })).toBeTruthy()
  expect(screen.queryByRole('heading', { name: 'Welcome to EverTower' })).toBeNull()
})
