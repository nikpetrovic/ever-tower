// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Item, PersonState } from '../../src/shared/types.ts'
import { Tower } from '../../src/web/App.tsx'
import { closing, towerState } from '../items.ts'

const state = (personId: string, mail?: 'none'): PersonState => ({ personId, status: 'idle', sessions: [personId], ...(mail && { mail }) })
const reply = (o: Partial<Item>): Item => ({ ...closing('admin-worker', '@Sam W News can you test it?'), id: 'c1', ...o })
const show = (o: Partial<Item>, states: PersonState[]) => render(<Tower state={towerState({ items: [reply(o)], states })} connected reload={async () => {}} />)
const MUTE = [state('admin-worker', 'none'), state('news-worker')]
beforeEach(() => { localStorage.clear(); localStorage.setItem('toYou', 'closed'); vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 204 }))) })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('says who didn’t get it and why, and passes it on with one click', async () => {
  show({ missed: ['news-worker'] }, MUTE)
  expect(screen.getByText(/Sam W News didn’t get this/).parentElement!.textContent).toContain('the role of Alex W Admin allows no messages')
  await userEvent.click(screen.getByRole('button', { name: 'Pass on to Sam W News' }))
  expect(fetch).toHaveBeenCalledWith('/api/items/c1/pass', expect.objectContaining({ method: 'POST', body: JSON.stringify({ to: 'news-worker' }) }))
})
it('says nothing when both can write to each other', () => {
  show({ missed: ['news-worker'] }, [state('admin-worker'), state('news-worker')])
  expect(screen.queryByText(/didn’t get this/)).toBeNull()
})
it('names the receiver’s role when that is the reason', () => {
  show({ missed: ['news-worker'] }, [state('admin-worker'), state('news-worker', 'none')])
  expect(screen.getByText(/didn’t get this/).parentElement!.textContent).toContain('the role of Sam W News allows no messages')
})
it('shows what has become of it', () => {
  const { unmount } = show({ passed: [{ personId: 'news-worker', isRead: false }] }, MUTE)
  expect(screen.getByText('On its way to Sam W News.')).toBeTruthy()
  unmount()
  show({ passed: [{ personId: 'news-worker', isRead: true }] }, MUTE)
  expect(screen.getByText('Passed on to Sam W News.')).toBeTruthy()
})
it('says where a result for the team was saved', () => {
  show({ saved: '/data/team/ever-news/sources-sam.md' }, MUTE)
  expect(screen.getByText(/Saved for the team in/).textContent).toContain('/data/team/ever-news/sources-sam.md')
})
it('says why it couldn’t be passed on', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ message: 'Messages are paused' }, { status: 409 })))
  show({ missed: ['news-worker'] }, MUTE)
  await userEvent.click(screen.getByRole('button', { name: 'Pass on to Sam W News' }))
  expect((await screen.findByRole('alert')).textContent).toBe('Messages are paused')
})
