// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Item, PersonState } from '../../src/shared/types.ts'
import { Tower } from '../../src/web/App.tsx'
import { closing, reply, towerState } from '../items.ts'

const states: PersonState[] = [{ personId: 'news-worker', status: 'idle', sessions: ['Rain'] }]
const show = (...items: Item[]) => render(<Tower state={towerState({ items, states })} connected reload={async () => {}} />)
const panel = () => within(screen.getByRole('complementary', { name: 'To you' }))
const click = (name: string) => userEvent.click(panel().getByRole('button', { name }))
const mine = (to = 'news-worker', o = {}) => ({ ...reply(to, 'Yes', o), id: `u1:${to}` })
const fetched = vi.fn<(url: string, request: RequestInit) => Promise<Response>>()
beforeEach(() => { localStorage.clear(); fetched.mockReset().mockImplementation(async () => new Response(null, { status: 204 })); vi.stubGlobal('fetch', fetched) })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('asks first, and says who will be told', async () => {
  show(mine())
  await click('Remove')
  expect(fetched).not.toHaveBeenCalled()
  expect(panel().getByText(/Sam W News will be told to ignore it/)).toBeTruthy()
  await click('Keep it')
  expect(panel().queryByText(/will be told/)).toBeNull()
  await click('Remove')
  await click('Remove it')
  expect(fetched.mock.calls).toMatchObject([['/api/messages/u1%3Anews-worker', { method: 'DELETE' }]])
})
it('says who can’t be told', async () => {
  show(mine('admin-worker'))
  await click('Remove')
  expect(panel().getByText(/Alex W Admin isn’t running and won’t be told/)).toBeTruthy()
})
it('tells nobody about a message that was not sent', async () => {
  show(mine('news-worker', { state: 'failed' }))
  await click('Remove')
  expect(panel().getByText(/It was not sent, so nobody has to be told/)).toBeTruthy()
})
it('only hides a message from an agent, and only in the panel', async () => {
  show({ ...closing('news-worker', 'Done.'), id: 'c1' })
  expect(within(screen.getByRole('main')).queryByRole('button', { name: 'Remove' })).toBeNull()
  await click('Remove')
  expect(panel().getByText(/only here\. Sam W News isn’t told/)).toBeTruthy()
  await click('Remove it')
  expect(fetched.mock.calls).toMatchObject([['/api/items/c1', { method: 'DELETE' }]])
})
it('is not there while a message is being sent', () => {
  show(mine('news-worker', { state: 'sending' }))
  expect(panel().queryByRole('button', { name: 'Remove' })).toBeNull()
})
it('removes a message to everyone as a whole, and says when it did not work', async () => {
  show(mine('news-worker', { audience: 'all' }), mine('admin-worker', { audience: 'all' }))
  await click('Remove')
  fetched.mockResolvedValueOnce(Response.json({ message: 'This message is still being sent.' }, { status: 409 }))
  await click('Remove it')
  expect(fetched.mock.calls[0]![0]).toBe('/api/messages/u1')
  expect(panel().getByRole('alert').textContent).toMatch(/still being sent/)
})
it('is also in the list and the lanes', async () => {
  show(mine())
  const main = within(screen.getByRole('main'))
  expect(main.getByRole('button', { name: 'Remove' })).toBeTruthy()
  await userEvent.click(screen.getByRole('button', { name: 'Lanes' }))
  expect(main.getByRole('button', { name: 'Remove' })).toBeTruthy()
})
