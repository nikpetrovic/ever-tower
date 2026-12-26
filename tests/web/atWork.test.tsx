// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { Status } from '../../src/shared/types.ts'
import { Tower } from '../../src/web/App.tsx'
import { closing, towerState } from '../items.ts'

beforeEach(() => { localStorage.clear() })
afterEach(cleanup)
const chat = { id: 'c1', name: 'With Sam', members: ['news-worker'], updates: 'none' as const }
const tower = (all: Record<string, Status>, items = [closing('news-worker', 'Hi.', { chat: 'c1' })]) => (
  <Tower state={towerState({ items, states: towerState().people.map((p) => ({ personId: p.id, status: all[p.id] ?? 'idle', sessions: [] })), conversations: [...towerState().conversations, chat] })} connected reload={async () => {}} />
)
const line = () => screen.getByRole('main').querySelector('.at-work')?.textContent ?? null
const press = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }))

it('a conversation says when its agent works or waits for you, and nothing of others', async () => {
  const { rerender } = render(tower({ 'news-worker': 'working', 'admin-worker': 'working' }))
  await press(/^With Sam/)
  expect(line()).toBe('Sam W News is working')
  rerender(tower({ 'news-worker': 'waiting' }))
  expect(line()).toBe('Sam W News waits for you in the console')
  rerender(tower({ 'admin-worker': 'working' }))
  expect(line()).toBeNull()
})
it('the list names up to three, but not in Lanes', async () => {
  const { rerender } = render(tower({ 'news-worker': 'working', 'admin-worker': 'working' }))
  expect(line()).toBe('Alex W Admin and Sam W News are working')
  rerender(tower({ 'news-worker': 'working', 'admin-worker': 'working', 'news-liaison': 'working', 'admin-liaison': 'working' }))
  expect(line()).toBe('4 agents are working')
  await press('Liaisons')
  expect(line()).toBe('Robin L Admin and Nora L News are working')
  await press('Lanes')
  expect(line()).toBeNull()
})
it('a long reply shows its question apart, and in one piece when opened', async () => {
  const text = `I compared four services. ${'Some detail. '.repeat(40)}\n\nShall I use the first one?`
  render(tower({}, [closing('news-worker', text, { chat: 'c1', forYou: 'open' })]))
  await press(/^With Sam/)
  const main = within(screen.getByRole('main'))
  const end = () => screen.getByRole('main').querySelector('.last-words')?.textContent
  expect(end()).toBe('Shall I use the first one?')
  await userEvent.click(main.getByRole('button', { name: 'Show more' }))
  expect(end()).toBeUndefined()
  expect(screen.getByRole('main').querySelector('.text')!.textContent).toBe(text)
  await userEvent.click(main.getByRole('button', { name: 'Show less' }))
  expect(end()).toBe('Shall I use the first one?')
})
it('a new conversation shows the photos of those you have chosen', async () => {
  render(tower({}))
  await press('+ New conversation')
  const dialog = screen.getByRole('dialog')
  for (const name of [/Nora L News/, /Sam W News/]) await userEvent.click(within(dialog).getByRole('button', { name }))
  const chosen = dialog.querySelector('.chosen')!
  expect(chosen.querySelectorAll('img')).toHaveLength(2)
  expect(chosen.textContent).toContain('goes to Nora L News and Sam W News')
})
