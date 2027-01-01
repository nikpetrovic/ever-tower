// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Item, PersonState } from '../../src/shared/types.ts'
import { Tower } from '../../src/web/App.tsx'
import { closing, towerState } from '../items.ts'

const BLOCK = '```needed\nwhat: The key of the dev server\nwhy: Nothing loads without it\nwhere: `.env.local`\nsteps:\n1. Open the file\n2. Write the key behind `KEY=`\n```'
const sam = (...names: string[]): PersonState[] => [{ personId: 'news-worker', status: 'idle', sessions: names, consoles: names.map((name) => ({ name, status: 'idle', attachId: null, sessionId: name })) }]
const needed = (o: Partial<Item> = {}): Item => ({ ...closing('news-worker', `${'Built it with care. '.repeat(40)}\n\n${BLOCK}`, { forYou: 'open' }), id: 'q', sessionId: 'b', ...o })
const show = (item = needed(), states = sam('a', 'b')) => render(<Tower state={towerState({ items: [item], states })} connected reload={async () => {}} />)
const panel = () => within(screen.getByRole('complementary', { name: 'To you' }))
let fetched: ReturnType<typeof vi.fn<(url: string, request: RequestInit) => Promise<Response>>>
beforeEach(() => {
  localStorage.clear(); localStorage.setItem('suggestions', 'off')
  fetched = vi.fn(async () => Response.json({}))
  vi.stubGlobal('fetch', fetched)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('shows what is missing in full, also when the message is shortened', () => {
  show()
  const card = panel().getByRole('region', { name: 'Only you can provide this' })
  expect(card.textContent).toContain('The key of the dev server')
  expect(within(card).getAllByRole('listitem').map((l) => l.textContent!.replaceAll('`', ''))).toEqual(['Open the file', 'Write the key behind KEY='])
  expect(panel().getByRole('button', { name: 'Show more' })).toBeTruthy()
})
it('tells the session that asked when it is done, once', async () => {
  show()
  await userEvent.click(panel().getByText('What is sent'))
  const shown = panel().getByText(/This approves nothing else/).textContent
  await userEvent.click(panel().getByRole('button', { name: 'It’s done, go on' }))
  expect(fetched).toHaveBeenCalledTimes(1)
  const body = JSON.parse(String(fetched.mock.calls[0]![1].body))
  expect(body).toMatchObject({ to: [{ personId: 'news-worker', session: 'b' }], answers: 'q', urgent: false })
  expect(body.text).toContain('The key of the dev server')
  expect(body.text).toBe(shown)
  await waitFor(() => expect(panel().getByRole('status').textContent).toContain('checks it and goes on'))
  expect(panel().queryByRole('button', { name: 'It’s done, go on' })).toBeNull()
})
it('says why it can’t be confirmed when nobody is running', () => {
  show(needed(), sam())
  expect(panel().queryByRole('button', { name: 'It’s done, go on' })).toBeNull()
  expect(panel().getByText(/isn’t running/)).toBeTruthy()
})
it('has no button once it is settled', () => {
  show(needed({ forYou: 'done', text: BLOCK }))
  expect(panel().getByRole('region', { name: 'Only you can provide this' })).toBeTruthy()
  expect(panel().queryByRole('button', { name: 'It’s done, go on' })).toBeNull()
})
it('keeps a block as it was written when the card would leave something out', () => {
  show(needed({ text: BLOCK.replace('steps:\n', 'steps:\nFirst of all\n') }))
  expect(panel().queryByRole('region', { name: 'Only you can provide this' })).toBeNull()
  expect(panel().getByText(/First of all/)).toBeTruthy()
})
