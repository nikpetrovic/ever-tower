// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { PortraitState, RunningAgent } from '../../src/shared/types.ts'
import { Tower } from '../../src/web/App.tsx'
import { choicesFor, towerState } from '../items.ts'

const goal: RunningAgent = { sessionId: 't1', name: 'Project goal', project: 'ever-tower', path: '/x/ever-tower', status: 'working' }
const NEW = '/photos/man-00000000-0000-4000-8000-000000000001.png'
const nothing: PortraitState = { photos: [], canCreate: true, making: null, problem: null }
let now: PortraitState
let asked: string[]
const dialog = () => within(screen.getByRole('dialog', { name: 'Agent details' }))
const photos = () => dialog().getAllByRole<HTMLInputElement>('radio')
const open = async (portraits?: PortraitState) => {
  if (portraits) now = portraits
  render(<Tower state={towerState({ running: [goal], ...(portraits && { portraits }) })} connected reload={async () => {}} />)
  await userEvent.click(screen.getByRole('button', { name: '1 new agent' }))
  await dialog().findAllByRole('radio')
}
beforeEach(() => {
  localStorage.clear()
  asked = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, request?: RequestInit) => {
    if (!url.startsWith('/api/portraits')) return Response.json(choicesFor(goal))
    asked.push(request?.method ?? 'GET')
    if (request?.method === 'POST') now = { ...now, making: { done: 0, total: 6 }, problem: null }
    return Response.json(now)
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('creates photos on request; new ones come first, but the chosen one stays chosen', async () => {
  await open(nothing)
  const before = photos()
  const chosen = before.find((p) => p.checked)!.getAttribute('aria-label')
  await userEvent.click(dialog().getByRole('button', { name: 'Create new photos' }))
  expect(await dialog().findByText(/0 of 6 done/)).toBeTruthy()
  expect(dialog().queryByRole('button', { name: 'Create new photos' })).toBeNull()
  now = { ...nothing, photos: [NEW], making: { done: 1, total: 6 } }
  await dialog().findByText(/1 of 6 done/, {}, { timeout: 4000 })
  expect(photos()).toHaveLength(before.length + 1)
  expect(photos()[0]!.parentElement!.querySelector('img')!.getAttribute('src')).toBe(NEW)
  expect(photos().find((p) => p.checked)!.getAttribute('aria-label')).toBe(chosen)
})
it('says quietly why it didn’t work, and everything else goes on', async () => {
  await open({ ...nothing, problem: 'Copilot made no picture.' })
  expect(dialog().getByText(/couldn’t be created\. Copilot made no picture\./)).toBeTruthy()
  expect(dialog().queryByRole('alert')).toBeNull()
  expect(dialog().getByRole('button', { name: 'Try again' })).toBeTruthy()
  expect(photos().length).toBeGreaterThan(3)
  expect(dialog().getByLabelText('Use your own photo')).toBeTruthy()
})
it('offers no button where it can’t work, and spends nothing by itself', async () => {
  await open()
  expect(dialog().getByText(/needs GitHub Copilot/)).toBeTruthy()
  expect(dialog().queryByRole('button', { name: 'Create new photos' })).toBeNull()
  expect(asked).toEqual([])
  cleanup()
  localStorage.clear()
  await open(nothing)
  expect(asked).toEqual(['GET'])
})
it('shows who it will be: the chosen photo in large, with the name and the role', async () => {
  await open(nothing)
  const card = within(dialog().getByRole('region', { name: 'Person' }))
  const large = () => card.getAllByRole('presentation')[0]!.getAttribute('src')
  const other = photos().find((p) => !p.checked)!
  await userEvent.click(other)
  expect(large()).toBe(other.parentElement!.querySelector('img')!.getAttribute('src'))
  await userEvent.clear(dialog().getByLabelText('Name'))
  expect(card.getByText('No name yet')).toBeTruthy()
  await userEvent.type(dialog().getByLabelText('Name'), 'Otto Tower')
  expect(card.getByText('Otto Tower')).toBeTruthy()
  expect(card.getByText('ever-tower worker')).toBeTruthy()
})
