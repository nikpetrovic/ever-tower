// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Conversation, Item } from '../../src/shared/types.ts'
import { Tower } from '../../src/web/App.tsx'
import { closing, towerState } from '../items.ts'

const mine: Conversation = { id: 'c1', name: 'Nora and Sam', members: ['news-liaison', 'news-worker'], updates: 'none' }
const reload = vi.fn(async () => {})
let fetched: ReturnType<typeof vi.fn>
const tower = (o: Partial<Conversation> = {}, items: Item[] = []) => <Tower state={towerState({ items, conversations: [...towerState().conversations, { ...mine, ...o }] })} connected reload={reload} />
const section = (name: string) => within(screen.getByRole('region', { name }))
const click = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }))
const title = () => within(screen.getByRole('main')).getByRole('heading', { level: 1 }).textContent

beforeEach(() => {
  localStorage.clear()
  fetched = vi.fn(async () => new Response('{}', { status: 200 }))
  vi.stubGlobal('fetch', fetched)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('the menu', () => {
  it('keeps your conversations, groups and people apart', () => {
    render(tower())
    expect(section('Your conversations').getByRole('button', { name: 'Nora and Sam' })).toBeTruthy()
    expect(section('Your conversations').getByRole('button', { name: '+ New conversation' })).toBeTruthy()
    expect(section('Your conversations').queryByRole('button', { name: 'Liaisons' })).toBeNull()
    expect(section('Teams and groups').getByRole('button', { name: 'Liaisons' })).toBeTruthy()
    expect(section('Agents').getByRole('button', { name: /^Sam W News/ })).toBeTruthy()
  })
  it('offers to close only what you created', () => {
    render(tower())
    expect(screen.getAllByRole('button', { name: /^Close / }).map((b) => b.getAttribute('aria-label')).filter((n) => !/panel|To you/.test(n ?? ''))).toEqual(['Close Nora and Sam'])
  })
})

describe('closing a conversation', () => {
  it('leaves it and shows Everything', async () => {
    render(tower())
    await click('Nora and Sam')
    expect(title()).toBe('Nora and Sam')
    await click('Close Nora and Sam')
    expect(fetched).toHaveBeenCalledWith('/api/conversations/c1', expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ closed: true }) }))
    expect(reload).toHaveBeenCalled()
    expect(title()).toBe('Everything')
  })
  it('keeps it under Closed, where a click opens it again', async () => {
    render(tower({ closed: true }))
    expect(screen.queryByRole('button', { name: 'Close Nora and Sam' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Open Nora and Sam again' })).toBeNull()
    await click('Closed (1)')
    await click('Open Nora and Sam again')
    expect(fetched).toHaveBeenCalledWith('/api/conversations/c1', expect.objectContaining({ body: JSON.stringify({ closed: false }) }))
  })
  it('still tells you about new messages in it', () => {
    // An open panel would show them, and count them as read.
    localStorage.setItem('toYou', 'closed')
    const view = render(tower({ closed: true }))
    view.rerender(tower({ closed: true }, [closing('news-worker', 'Done.', { forYou: null, chat: 'c1', at: '2099-01-01T10:00:00.000Z' })]))
    expect(within(screen.getByRole('button', { name: /^Closed \(1\)/ })).getByTitle('1 new')).toBeTruthy()
  })
  it('says when it didn’t work, and stays', async () => {
    fetched.mockResolvedValue(new Response(JSON.stringify({ message: 'No space left' }), { status: 500 }))
    render(tower())
    await click('Nora and Sam')
    await click('Close Nora and Sam')
    expect((await screen.findByRole('alert')).textContent).toContain('No space left')
    expect(title()).toBe('Nora and Sam')
  })
  it('has no window either', async () => {
    localStorage.setItem('view', 'Windows')
    render(tower({ closed: true }))
    expect(screen.queryByRole('region', { name: 'Nora and Sam' })).toBeNull()
  })
})
