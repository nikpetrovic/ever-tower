// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Item, PersonState } from '../../src/shared/types.ts'
import { Tower } from '../../src/web/App.tsx'
import { closing, item, reply, towerState } from '../items.ts'

const open = (personId: string, ...names: string[]): PersonState =>
  ({ personId, status: 'idle', sessions: names, consoles: names.map((name) => ({ name, status: 'idle', attachId: null })) })
const tower = (items: Item[], states = [open('admin-worker', 'Admin work')]) => <Tower state={towerState({ items, states })} connected reload={async () => {}} />
const show = (items: Item[], states?: PersonState[]) => render(tower(items, states))
const info = item({ id: 'm1', from: 'admin-worker', to: 'news-worker', text: 'The API is ready.' })
const box = () => within(screen.getByRole('complementary', { name: 'To you' }))
const text = () => box().getByRole<HTMLTextAreaElement>('combobox', { name: 'Message' })
const answer = () => userEvent.click(within(screen.getAllByRole('article')[0]!).getByRole('button', { name: 'Answer' }))
const sent = () => JSON.parse((vi.mocked(fetch).mock.calls.find(([url]) => url === '/api/messages')![1] as RequestInit).body as string)

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('suggestions', 'off')
  localStorage.setItem('toYou', 'closed')
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })))
})
afterEach(() => { history.replaceState(null, '', '/'); cleanup(); vi.unstubAllGlobals() })

it('answers a message between agents in the panel, and only its author gets it', async () => {
  show([info])
  await answer()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(box().getByText('The API is ready.')).toBeTruthy()
  expect(document.activeElement).toBe(text())
  await userEvent.type(text(), 'No, it is not.{Enter}')
  await waitFor(() => expect(sent()).toMatchObject({ to: [{ personId: 'admin-worker', session: 'Admin work' }], text: '> The API is ready.\n\nNo, it is not.', answers: 'm1' }))
})
it('shows what the agent replies, next to what was sent', async () => {
  const { rerender } = show([info])
  await answer()
  rerender(tower([info, reply('admin-worker', 'Which version?', { answers: 'm1' }), closing('admin-worker', 'Version two.', { id: 'c2', at: '2026-01-03T10:00:00.000Z' })]))
  expect(box().getByText('The API is ready.')).toBeTruthy()
  expect(box().getAllByText('Which version?').length).toBeGreaterThan(0)
  expect(box().getByText('Version two.')).toBeTruthy()
})
it('says in the panel that the agent is working', async () => {
  show([info], [{ ...open('admin-worker', 'Admin work'), status: 'working' }])
  await answer()
  expect(box().getByText('Alex W Admin is working')).toBeTruthy()
})
it('opens beside the lanes and in a group of agents, and closes again', async () => {
  localStorage.setItem('view', 'Lanes')
  localStorage.setItem('conversation', 'liaisons')
  show([item({ id: 'l1', from: 'admin-liaison', to: 'news-liaison', text: 'The API is ready.' })], [open('admin-liaison', 'Admin talk')])
  await answer()
  expect(box().getByText('The API is ready.')).toBeTruthy()
  await userEvent.click(box().getByRole('button', { name: 'Close' }))
  expect(screen.queryByRole('complementary', { name: 'To you' })).toBeNull()
})
it('keeps what was typed when it is closed', async () => {
  show([info])
  await answer()
  await userEvent.type(text(), 'Half a')
  await userEvent.click(box().getByRole('button', { name: 'Close' }))
  await answer()
  expect(text().value).toBe('> The API is ready.\n\nHalf a')
})
it('takes the place of a profile', async () => {
  show([info])
  await userEvent.click(screen.getAllByRole('button', { name: /Alex W Admin/ })[0]!)
  await screen.findByRole('complementary', { name: 'Profile of Alex W Admin' })
  await answer()
  expect(screen.queryByRole('complementary', { name: 'Profile of Alex W Admin' })).toBeNull()
  expect(box().getByText('The API is ready.')).toBeTruthy()
})
it('starts no answer where only the console counts, and says so', async () => {
  show([closing('admin-worker', 'Shall I push it?', { id: 'c1', forYou: 'open' })])
  await userEvent.click(within(screen.getAllByRole('article')[0]!).getByRole('button', { name: 'How to answer' }))
  expect(box().getByText('Answer in the console')).toBeTruthy()
  expect(text().value).toBe('')
})
it('doesn’t disturb a message that is being edited', async () => {
  localStorage.setItem('toYou', 'open')
  show([info, reply('admin-worker', 'Old words', { canEdit: true })])
  await userEvent.click(box().getByRole('button', { name: 'Edit' }))
  await waitFor(() => expect(text().value).toBe('Old words'))
  await answer()
  expect(text().value).toBe('Old words')
})
it('offers no answer to someone who has left', () => {
  const state = towerState({ items: [info] })
  render(<Tower state={{ ...state, people: state.people.map((p) => (p.id === 'admin-worker' ? { ...p, former: { by: 'x', name: 'Henry C Admin', at: '2026-01-02T10:00:00.000Z' } } : p)) }} connected reload={async () => {}} />)
  expect(within(screen.getByRole('article')).queryByRole('button', { name: 'Answer' })).toBeNull()
})
