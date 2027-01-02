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
const box = () => within(screen.getByRole('dialog', { name: 'Message' }))
const answer = () => userEvent.click(within(screen.getByRole('article')).getByRole('button', { name: 'Answer' }))
const sent = () => JSON.parse((vi.mocked(fetch).mock.calls.find(([url]) => url === '/api/messages')![1] as RequestInit).body as string)

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('suggestions', 'off')
  localStorage.setItem('toYou', 'closed')
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('answers a message between agents from the list, and only its author gets it', async () => {
  show([info])
  await answer()
  expect(box().getByText('The API is ready.')).toBeTruthy()
  await userEvent.type(box().getByLabelText('Your answer to Alex W Admin'), 'No, @all, it is not.{Enter}')
  await waitFor(() => expect(sent()).toMatchObject({ to: [{ personId: 'admin-worker', session: 'Admin work' }], text: '> The API is ready.\n\nNo, @all, it is not.', answers: 'm1', audience: null }))
})
it('answers from the lanes too', async () => {
  localStorage.setItem('view', 'Lanes')
  show([info])
  await answer()
  expect(box().getByText('The API is ready.')).toBeTruthy()
})
it('shows what was answered, and lets the user write more', async () => {
  const { rerender } = show([info])
  await answer()
  rerender(tower([info, reply('admin-worker', 'Which version?', { answers: 'm1' }), reply('admin-worker', 'Something else')]))
  expect(box().getByText('Which version?')).toBeTruthy()
  expect(box().queryByText('Something else')).toBeNull()
  expect(box().getByLabelText('Write more to Alex W Admin')).toBeTruthy()
})
it('says no time when only the day is known', async () => {
  show([{ ...info, dateOnly: true }])
  await answer()
  expect(screen.getByRole('dialog').querySelector('.message-head time')).toBeNull()
  expect(screen.getByRole('dialog').querySelector('.message-head small')!.textContent).toBe('2 January 2026')
})
it('keeps what was typed when it is closed', async () => {
  show([info])
  await answer()
  await userEvent.type(box().getByRole('textbox'), 'Half a')
  await userEvent.click(box().getByRole('button', { name: 'Close' }))
  await answer()
  expect(box().getByRole<HTMLTextAreaElement>('textbox').value).toBe('Half a')
})
it('keeps the words as typed when sending fails', async () => {
  vi.mocked(fetch).mockImplementation(async () => new Response(JSON.stringify({ error: 'Not now.' }), { status: 400 }))
  show([info])
  await answer()
  await userEvent.type(box().getByRole('textbox'), 'Hello{Enter}')
  expect(await box().findByRole('alert')).toBeTruthy()
  expect(box().getByRole<HTMLTextAreaElement>('textbox').value).toBe('Hello')
})
it('asks which session gets it when there are several', async () => {
  show([info], [open('admin-worker', 'One', 'Two')])
  await answer()
  await userEvent.type(box().getByRole('textbox'), 'Hello')
  expect(box().getByRole<HTMLButtonElement>('button', { name: 'Send' }).disabled).toBe(true)
  expect(box().queryByText(/Answer in your conversation/)).toBeNull()
})
it('sends a one-click answer to the session that asked, not to the chosen one', async () => {
  const two = open('admin-worker', 'One', 'Two')
  const state: PersonState = { ...two, consoles: two.consoles!.map((c, i) => ({ ...c, sessionId: `s${i + 1}` })), chosen: { name: 'One', isOpen: true } }
  show([closing('admin-worker', 'Should it be blue?', { id: 'c1', forYou: 'open', sessionId: 's2' })], [state])
  await answer()
  await userEvent.click(await box().findByRole('button', { name: 'Yes' }))
  await waitFor(() => expect(sent()).toMatchObject({ to: [{ personId: 'admin-worker', session: 'Two' }], answers: 'c1' }))
})
it('warns of a password before it is sent', async () => {
  show([info])
  await answer()
  await userEvent.type(box().getByRole('textbox'), `password=${'hunter2'.repeat(3)}{Enter}`)
  expect(box().getByText(/looks like it contains a password/)).toBeTruthy()
  expect(fetch).not.toHaveBeenCalledWith('/api/messages', expect.anything())
  await userEvent.click(box().getByRole('button', { name: 'Send anyway' }))
  await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/messages', expect.anything()))
})
it('puts a question aside, and has no text box where only the console counts', async () => {
  show([closing('admin-worker', 'Shall I push it?', { id: 'c1', forYou: 'open' })])
  await userEvent.click(within(screen.getByRole('article')).getByRole('button', { name: 'How to answer' }))
  expect(box().getByText('Answer in the console')).toBeTruthy()
  expect(box().queryByRole('textbox')).toBeNull()
  await userEvent.click(box().getByRole('button', { name: 'Not needed' }))
  expect(fetch).toHaveBeenCalledWith('/api/items/c1/aside', expect.objectContaining({ method: 'PUT' }))
})
it('leads to the message in the list', async () => {
  localStorage.setItem('view', 'Lanes')
  show([info])
  await answer()
  await userEvent.click(box().getByRole('button', { name: 'Show in list' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('button', { name: 'List' }).getAttribute('aria-pressed')).toBe('true')
})
it('offers no answer to someone who has left', () => {
  const state = towerState({ items: [info] })
  render(<Tower state={{ ...state, people: state.people.map((p) => (p.id === 'admin-worker' ? { ...p, former: { by: 'x', name: 'Henry C Admin', at: '2026-01-02T10:00:00.000Z' } } : p)) }} connected reload={async () => {}} />)
  expect(within(screen.getByRole('article')).queryByRole('button', { name: 'Answer' })).toBeNull()
})
