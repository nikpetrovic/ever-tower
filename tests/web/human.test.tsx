// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Item, PersonState } from '../../src/shared/types.ts'
import { Tower } from '../../src/web/App.tsx'
import { testConfig } from '../config.ts'
import { closing, reply, towerState } from '../items.ts'

const states: PersonState[] = [{ personId: 'news-worker', status: 'idle', sessions: ['Rain'] }]
const people = testConfig.people.map((p) => ({ ...p, character: 'Likes bad jokes' }))
const show = (...items: Item[]) => render(<Tower state={towerState({ items, states, people })} connected reload={async () => {}} />)
const panel = () => within(screen.getByRole('complementary', { name: 'To you' }))
const fetched = vi.fn(async (_url: string, _request: RequestInit) => Response.json({}))
beforeEach(() => { localStorage.clear(); fetched.mockClear(); vi.stubGlobal('fetch', fetched) })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('shows reactions under a message, also those to its copies', () => {
  const copy = (to: string) => ({ ...reply(to, 'A joke', { audience: 'all' }), id: `u:${to}` })
  const laugh = (from: string, emoji: string) => ({ ...closing(from, emoji), reactsTo: `u:${from}` })
  show(copy('news-worker'), copy('admin-worker'), laugh('news-worker', '😂'), laugh('admin-worker', '🙄'))
  expect(panel().getAllByLabelText('Reactions')).toHaveLength(1)
  expect(panel().getByLabelText('Reactions').textContent).toBe('😂 Sam🙄 Alex')
  expect(within(screen.getByRole('main')).getByLabelText('Reactions')).toBeTruthy()
})
it('shows a character in the profile and changes it', async () => {
  show()
  await userEvent.click(screen.getAllByRole('button', { name: /Sam W News/ })[0]!)
  const profile = within(screen.getByRole('complementary', { name: /Profile of Sam/ }))
  expect(profile.getByText(/Likes bad jokes/)).toBeTruthy()
  await userEvent.click(profile.getByRole('button', { name: 'Edit profile' }))
  const box = profile.getByLabelText('Character')
  await userEvent.clear(box)
  await userEvent.type(box, 'Very calm')
  await userEvent.click(profile.getByRole('button', { name: 'Save character' }))
  expect(fetched.mock.calls).toMatchObject([['/api/people/news-worker', { method: 'PATCH', body: JSON.stringify({ character: 'Very calm' }) }]])
})
it('warns when a message calls everyone but goes to one', async () => {
  show()
  const box = panel().getByRole('combobox', { name: 'Message' })
  await userEvent.type(box, 'Everyone, please welcome @Sam W News!')
  expect(panel().getByText(/Only Sam W News gets this. Type @all to reach everyone./)).toBeTruthy()
  await userEvent.type(box, ' @all')
  expect(panel().queryByText(/Only Sam/)).toBeNull()
})
