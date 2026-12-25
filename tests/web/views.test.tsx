// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TowerState } from '../../src/shared/types.ts'
import { Tower } from '../../src/web/App.tsx'
import { laneSpan } from '../../src/web/lanes.ts'
import { item, noteToYou, towerState, update } from '../items.ts'

const show = (state: Partial<TowerState> = {}) => render(<Tower state={towerState(state)} connected reload={async () => {}} />)
const click = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }))
beforeEach(() => localStorage.clear())
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('laneSpan', () => {
  const order = ['admin-worker', 'admin-liaison', 'news-liaison', 'news-worker']
  it('covers the lanes between sender and recipient', () => {
    expect(laneSpan(item({ from: 'news-worker', to: 'admin-worker' }), order)).toEqual({ from: 0, to: 3, arrow: 'left' })
    expect(laneSpan(item(), order)).toEqual({ from: 1, to: 2, arrow: 'right' })
  })
  it('keeps notes, updates and outside messages in one lane', () => {
    expect(laneSpan(noteToYou('admin-liaison'), order)).toEqual({ from: 1, to: 1, arrow: null })
    expect(laneSpan(update('news-worker', 'x'), order)).toEqual({ from: 3, to: 3, arrow: null })
    expect(laneSpan(item({ from: { type: 'outside', name: 'T' } }), order)).toEqual({ from: 2, to: 2, arrow: null })
  })
})

describe('windows', () => {
  it('shows one window per saved conversation except Everything, with the logo', async () => {
    show({ items: [item({ text: 'one' }), update('admin-worker', 'two')] })
    await click('Windows')
    const windows = screen.getAllByRole('region')
    expect(windows.map((w) => w.getAttribute('aria-label'))).toEqual(['Liaisons', 'Worker updates'])
    expect(windows.map((w) => within(w).getAllByRole('article').length)).toEqual([1, 1])
    expect(screen.getByText('EverTower')).toBeTruthy()
  })
})

describe('lanes', () => {
  it('has a lane for each member of the conversation', async () => {
    show({ items: [item()] })
    await click('Lanes')
    expect(document.querySelectorAll('.lane')).toHaveLength(4)
    await click('Liaisons')
    expect([...document.querySelectorAll('.lane')].map((h) => h.textContent)).toEqual(['Robin L AdminIdleever-admin liaison', 'Nora L NewsIdleever-news liaison'])
    expect(screen.getAllByRole('article')).toHaveLength(1)
  })
})

it('remembers the view and the conversation', async () => {
  show()
  await click('Liaisons')
  await click('Lanes')
  cleanup()
  show()
  expect(screen.getByRole('button', { name: 'Lanes' }).getAttribute('aria-pressed')).toBe('true')
  expect(screen.getByRole('button', { name: 'Liaisons' }).getAttribute('aria-current')).toBe('true')
})

it('names notes and updates in the lanes', async () => {
  show({ items: [{ ...noteToYou('admin-liaison'), at: '2026-01-02T09:00:00.000Z' }, update('news-worker', 'x')] })
  await click('Lanes')
  expect(screen.getAllByRole('article').map((a) => a.querySelector('.who')!.textContent!.trim())).toEqual(['Robin L Admin to you Note', 'Sam W News about their work Update'])
})

describe('profile', () => {
  it('opens beside the messages and closes with Escape', async () => {
    show({ items: [item()] })
    await click(/^Sam W News/)
    expect(screen.getAllByRole('article')).toHaveLength(1)
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('complementary', { name: /^Profile/ })).toBeNull()
  })
  it('opens from a photo and filters with "Show only messages from Nora L News"', async () => {
    show({ items: [item({ from: 'news-liaison', to: 'admin-liaison', text: 'mine', summary: 'Rain rule' }), item({ text: 'other' })] })
    await userEvent.click(within(screen.getAllByRole('article')[0]!).getByRole('button', { name: 'Open profile of Nora L News' }))
    const profile = within(screen.getByRole('complementary', { name: /^Profile/ }))
    expect(profile.getByText('ever-news liaison')).toBeTruthy()
    expect(profile.getByText(/Rain rule/)).toBeTruthy()
    await userEvent.click(profile.getByRole('button', { name: 'Show only messages from Nora L News' }))
    expect(screen.queryByRole('complementary', { name: /^Profile/ })).toBeNull()
    expect(screen.getAllByRole('article')).toHaveLength(1)
    await click(/^Only from Nora L News/)
    expect(screen.getAllByRole('article')).toHaveLength(2)
  })
  it('masks secrets in the summary of the work', async () => {
    show({ items: [update('news-worker', 'Set password=hunter2secret')] })
    await click(/^Sam W News/)
    expect(document.body.textContent).not.toContain('hunter2secret')
  })
  it('saves a changed name', async () => {
    const fetch = vi.fn(async () => new Response('{}'))
    vi.stubGlobal('fetch', fetch)
    show()
    await click(/^Sam W News/)
    await click('Change name or photo')
    const name = screen.getByLabelText('Name')
    await userEvent.clear(name)
    await userEvent.type(name, 'Tom W News')
    await click('Save name')
    expect(fetch).toHaveBeenCalledWith('/api/people/news-worker', expect.objectContaining({ method: 'PATCH', body: '{"name":"Tom W News"}' }))
  })
  it('sends a new photo', async () => {
    const fetch = vi.fn(async () => new Response('{}'))
    vi.stubGlobal('fetch', fetch)
    show()
    await click(/^Sam W News/)
    await click('Change name or photo')
    await userEvent.upload(screen.getByLabelText('Photo'), new File(['x'], 'me.png', { type: 'image/png' }))
    expect(fetch).toHaveBeenCalledWith('/api/people/news-worker/photo', expect.objectContaining({ method: 'PUT' }))
  })
  it('shows in the people list who is working and in which session, also next to a waiting one', () => {
    show({ states: [
      { personId: 'admin-worker', status: 'waiting', sessions: ['Fix login', 'Write docs'], consoles: [{ name: 'Fix login', status: 'waiting', attachId: null }, { name: 'Write docs', status: 'working', attachId: null }] },
      { personId: 'news-worker', status: 'idle', sessions: ['Rain'], consoles: [{ name: 'Rain', status: 'idle', attachId: null }] },
    ] })
    const entry = (name: RegExp) => screen.getByRole('button', { name }).textContent
    expect(entry(/^Alex W Admin/)).toBe('Alex W Adminever-admin workerWorkingWrite docs')
    expect(entry(/^Sam W News/)).toBe('Sam W Newsever-news worker')
  })
  it('shows the status of everyone at the top of the lanes', async () => {
    show({ states: [
      { personId: 'admin-worker', status: 'working', sessions: ['Fix login'], consoles: [{ name: 'Fix login', status: 'working', attachId: null }] },
      { personId: 'news-worker', status: 'idle', sessions: ['Rain'], consoles: [{ name: 'Rain', status: 'idle', attachId: null }] },
      { personId: 'admin-liaison', status: 'offline', sessions: [], consoles: [] },
      { personId: 'news-liaison', status: 'standby', sessions: ['ever-news-liaison'], consoles: [{ name: 'ever-news-liaison', status: 'standby', attachId: null }] },
    ] })
    await click('Lanes')
    const rows = [...document.querySelectorAll('.lane')].map((l) => [...l.querySelectorAll('.lane-row-text')].map((r) => r.textContent))
    expect(rows).toContainEqual(['Alex W Admin', 'WorkingFix login', 'ever-admin worker'])
    expect(rows).toContainEqual(['Sam W News', 'IdleRain', 'ever-news worker'])
    expect(rows).toContainEqual(['Robin L Admin', 'Offline', 'ever-admin liaison'])
    expect(rows).toContainEqual(['Nora L News', 'Waitingever-news-liaison', 'ever-news liaison'])
  })
  it('tells how to open the console of a background session', async () => {
    const writeText = vi.fn(async () => {})
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    show({ states: [{ personId: 'news-liaison', status: 'working', sessions: ['ever-news-liaison'], consoles: [{ name: 'ever-news-liaison', status: 'working', attachId: '1a2b3c4d' }] }] })
    fireEvent.click(screen.getByRole('button', { name: /^Nora L News/ }))
    expect(screen.getByText('claude attach 1a2b3c4d')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
    expect(writeText).toHaveBeenCalledWith('claude attach 1a2b3c4d')
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeTruthy()
  })
  it('lists both session names when two workers are open', async () => {
    show({ states: [{ personId: 'admin-worker', status: 'working', sessions: ['Fix login', 'Write docs'] }] })
    await click(/^Alex W Admin/)
    expect(screen.getByText('Fix login')).toBeTruthy()
    expect(screen.getByText('Write docs')).toBeTruthy()
  })
})
