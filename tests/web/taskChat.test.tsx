// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Conversation, Item } from '../../src/shared/types.ts'
import { Tower } from '../../src/web/App.tsx'
import { closing, towerState } from '../items.ts'

const chat = (id: string, members: string[], o: Partial<Conversation> = {}): Conversation => ({ id, name: id, members, updates: 'none', ...o })
let server: Conversation[], items: Item[], fails: boolean
function Page() {
  const [conversations, setConversations] = useState(server)
  return <Tower state={towerState({ conversations, items, queue: { tasks: [], holdUps: {} } })} connected reload={async () => setConversations([...server])} />
}
const show = (own: Conversation[] = []) => { server = [...towerState().conversations, ...own]; return render(<Page />) }
const lane = (name: string) => within(screen.getByRole('region', { name }))
const pane = () => within(screen.getByRole('complementary', { name: 'Chat' }))
const noPane = () => expect(screen.queryByRole('complementary', { name: 'Chat' })).toBeNull()
const requests = () => vi.mocked(fetch).mock.calls.filter(([, r]) => r?.method).map(([url, r]) => [r!.method, url])

beforeEach(() => {
  localStorage.clear()
  history.replaceState(null, '', '/#tasks')
  items = []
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
afterEach(() => { cleanup(); vi.unstubAllGlobals(); history.replaceState(null, '', '/') })

it('opens a chat beside the tasks, and stays on the page', async () => {
  items = [closing('news-worker', 'The export is ready.', { id: 'c1' })]
  show([chat('mine', ['news-worker'])])
  noPane()
  await userEvent.click(lane('ever-news').getByRole('button', { name: 'Chat here with Sam W News' }))
  expect(pane().getByRole('combobox', { name: 'Chat with' }).textContent).toContain('Sam W News')
  expect(document.activeElement).toBe(pane().getByRole('combobox', { name: 'Message' }))
  expect(pane().getByRole('separator', { name: 'Width of the panel' })).toBeTruthy()
  expect([location.hash, screen.getByRole('heading', { level: 1, name: 'Tasks' }) !== null, requests()]).toEqual(['#tasks', true, []])
})
it('creates the chat when there is none yet, and opens a closed one again', async () => {
  show([chat('old', ['admin-worker'], { closed: true })])
  await userEvent.click(lane('ever-news').getByRole('button', { name: 'Chat here with Sam W News' }))
  await waitFor(() => pane())
  await userEvent.click(lane('ever-admin').getByRole('button', { name: 'Chat here with Alex W Admin' }))
  await waitFor(() => expect(pane().getByRole('combobox', { name: 'Chat with' }).textContent).toContain('Alex W Admin'))
  expect([requests(), location.hash]).toEqual([[['POST', '/api/conversations'], ['PATCH', '/api/conversations/old']], '#tasks'])
})
it('jumps to the whole conversation, from a project and from the pane', async () => {
  show([chat('mine', ['news-worker'])])
  await userEvent.click(lane('ever-news').getByRole('button', { name: 'Open chat with Sam W News' }))
  expect(screen.getByRole('heading', { level: 1, name: 'mine' })).toBeTruthy()
  expect(location.hash).toBe('')
  cleanup()
  history.replaceState(null, '', '/#tasks')
  show([chat('mine', ['news-worker'])])
  await userEvent.click(lane('ever-news').getByRole('button', { name: 'Chat here with Sam W News' }))
  await userEvent.type(pane().getByRole('combobox', { name: 'Message' }), 'Half a thought')
  await userEvent.click(pane().getByRole('button', { name: 'Open chat with Sam W News' }))
  noPane()
  expect(screen.getByRole<HTMLTextAreaElement>('combobox', { name: 'Message' }).value).toBe('Half a thought')
})
it('has a button for the whole page, which remembers the last one', async () => {
  show([chat('sam', ['news-worker']), chat('alex', ['admin-worker'])])
  const button = () => screen.getByRole('button', { name: 'Chat' })
  await userEvent.click(button())
  await userEvent.click(pane().getByRole('combobox', { name: 'Chat with' }))
  await userEvent.click(screen.getByRole('option', { name: /^Sam W News/ }))
  expect(button().getAttribute('aria-pressed')).toBe('true')
  await userEvent.click(button())
  noPane()
  await userEvent.click(button())
  expect(pane().getByRole('combobox', { name: 'Chat with' }).textContent).toContain('Sam W News')
  // It is still there after a reload of the page.
  cleanup()
  show([chat('sam', ['news-worker'])])
  await userEvent.click(pane().getByRole('button', { name: 'Close' }))
  noPane()
})
it('starts with the worker of the open project', async () => {
  history.replaceState(null, '', '/#tasks?project=ever-news')
  localStorage.setItem('tasksChatLast', 'admin-worker')
  show([chat('sam', ['news-worker']), chat('alex', ['admin-worker'])])
  await userEvent.click(screen.getByRole('button', { name: 'Chat' }))
  expect(pane().getByRole('combobox', { name: 'Chat with' }).textContent).toContain('Sam W News')
})
it('says why a chat can’t be opened', async () => {
  fails = true
  show()
  await userEvent.click(lane('ever-news').getByRole('button', { name: 'Chat here with Sam W News' }))
  expect((await lane('ever-news').findByRole('alert')).textContent).toBe('No space left')
  noPane()
})
it('makes room for a profile, and comes back after it', async () => {
  history.replaceState(null, '', '/#tasks?project=ever-news')
  show([chat('mine', ['news-worker'])])
  await userEvent.click(within(screen.getByRole('region', { name: 'Participants' })).getByRole('button', { name: 'Chat here with Sam W News' }))
  await userEvent.click(within(screen.getByRole('region', { name: 'Agents' })).getByRole('button', { name: /^Sam W News/ }))
  noPane()
  await userEvent.click(screen.getByRole('button', { name: 'Close' }))
  expect(pane().getByRole('combobox', { name: 'Message' })).toBeTruthy()
})
