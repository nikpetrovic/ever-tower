// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Conversation } from '../../src/shared/types.ts'
import { Tower } from '../../src/web/App.tsx'
import { towerState } from '../items.ts'

const chat = (id: string, members: string[], o: Partial<Conversation> = {}): Conversation => ({ id, name: id, members, updates: 'none', ...o })
let server: Conversation[]
let fails = false
/** Knows what the server has only after a reload, like the real page. */
function Page() {
  const [conversations, setConversations] = useState(server)
  return <Tower state={towerState({ conversations })} connected reload={async () => setConversations([...server])} />
}
const show = (own: Conversation[] = []) => { server = [...towerState().conversations, ...own]; render(<Page />) }
const start = () => userEvent.click(within(screen.getByRole('region', { name: 'People' })).getByRole('button', { name: 'Chat with Sam W News' }))
const title = () => within(screen.getByRole('main')).getByRole('heading', { level: 1 }).textContent
const requests = () => vi.mocked(fetch).mock.calls.filter(([, r]) => r?.method).map(([url, r]) => [r!.method, url, r!.body ? JSON.parse(String(r!.body)) : null])

beforeEach(() => {
  localStorage.clear()
  fails = false
  vi.stubGlobal('fetch', vi.fn(async (url: string, request?: RequestInit) => {
    if (fails) return Response.json({ message: 'No space left' }, { status: 500 })
    const body = request?.body ? JSON.parse(String(request.body)) as Partial<Conversation> : {}
    if (request?.method === 'POST' && url === '/api/conversations') {
      const created = chat('new', body.members as string[], { name: body.name! })
      server = [...server, created]
      return Response.json(created, { status: 201 })
    }
    if (request?.method === 'PATCH') server = server.map((c) => (url.endsWith(`/${c.id}`) ? { ...c, closed: undefined as never } : c))
    return Response.json({})
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('creates the conversation with one click, and puts the cursor into the text box', async () => {
  show([chat('both', ['news-worker', 'news-liaison']), chat('phone', ['signal', 'news-worker'])])
  await start()
  await waitFor(() => expect(title()).toBe('Sam W News'))
  expect(requests()).toEqual([['POST', '/api/conversations', { name: 'Sam W News', members: ['news-worker'], updates: 'none' }]])
  expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'Message' }))
})
it('opens the one that is there instead of a second one', async () => {
  show([chat('mine', ['news-worker'])])
  await start()
  expect([title(), requests()]).toEqual(['mine', []])
  // Once more from inside it: the cursor comes back.
  await start()
  expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'Message' }))
})
it('opens a closed one again', async () => {
  show([chat('old', ['news-worker'], { closed: true })])
  await start()
  await waitFor(() => expect(title()).toBe('old'))
  expect(requests()).toEqual([['PATCH', '/api/conversations/old', { closed: false }]])
})
it('starts from the profile too, which then makes room', async () => {
  show([chat('mine', ['news-worker'])])
  await userEvent.click(screen.getByRole('button', { name: /^Sam W News/ }))
  const profile = screen.getByRole('complementary', { name: 'Profile of Sam W News' })
  await userEvent.click(within(profile).getByRole('button', { name: 'Chat with Sam W News' }))
  await waitFor(() => expect(screen.queryByRole('complementary', { name: 'Profile of Sam W News' })).toBeNull())
  expect(title()).toBe('mine')
})
it('says when it didn’t work', async () => {
  show()
  fails = true
  await start()
  expect((await screen.findByRole('alert')).textContent).toBe('No space left')
})
