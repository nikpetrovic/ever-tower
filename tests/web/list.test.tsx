// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TowerState } from '../../src/shared/types.ts'
import { Tower } from '../../src/web/App.tsx'
import { ErrorBoundary } from '../../src/web/ErrorBoundary.tsx'
import { MessageText } from '../../src/web/MessageText.tsx'
import { item, noteToYou, towerState, update } from '../items.ts'

const show = (state: Partial<TowerState> = {}, connected = true) => {
  const view = render(<Tower state={towerState(state)} connected={connected} reload={async () => {}} />)
  return (next: Partial<TowerState>) => view.rerender(<Tower state={towerState(next)} connected={connected} reload={async () => {}} />)
}
const messages = () => screen.queryAllByRole('article')
beforeEach(() => localStorage.clear())
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('list', () => {
  it('shows the EverTower logo', () => {
    show()
    expect(screen.getByText('EverTower')).toBeTruthy()
  })
  it('renders text exactly, with <b> as characters', () => {
    const text = 'Line 1\n  <b>bold</b>  end'
    show({ items: [item({ text })] })
    expect(messages()[0]!.querySelector('.text')!.textContent).toBe(text)
    expect(messages()[0]!.querySelector('.text b')).toBeNull()
  })
  it('names sender and recipient', () => {
    show({ items: [item(), noteToYou('news-liaison'), item({ from: { type: 'outside', name: 'Tower work' } })] })
    expect(messages().map((m) => m.querySelector('.who')!.textContent.trim())).toEqual([
      'Robin L Admin to Nora L News', 'Nora L News to you Note', 'Tower work to Nora L News'])
  })
  it('marks messages of workers, so that they can look slightly different', () => {
    show({ items: [item({ from: 'admin-worker' }), item()] })
    expect(messages().map((m) => m.classList.contains('worker'))).toEqual([true, false])
  })
  it('labels edited notes, updates, and unconfirmed or failed messages', () => {
    show({ items: [{ ...noteToYou('news-liaison'), edited: true }, update('admin-worker', 'Built'), item({ delivery: 'unconfirmed' }), item({ delivery: 'failed' })] })
    expect(messages().map((m) => m.querySelector('.label, .tag')?.textContent)).toEqual(['Edited note', 'Update', 'Delivery not confirmed', 'Not delivered'])
  })
  it('hides a secret until it is clicked', async () => {
    show({ items: [item({ text: 'use password=hunter2secret now' })] })
    expect(document.body.textContent).not.toContain('hunter2secret')
    await userEvent.click(screen.getByRole('button', { name: /show hidden/i }))
    expect(messages()[0]!.querySelector('.text')!.textContent).toBe('use password=hunter2secret now')
  })
  it('covers a different secret that takes the place of a shown one', async () => {
    const view = render(<MessageText text="password=hunter2secret" />)
    await userEvent.click(screen.getByRole('button', { name: /show hidden/i }))
    view.rerender(<MessageText text="password=other3secret" />)
    expect(document.body.textContent).not.toContain('other3secret')
  })
  it('explains a failure of the page instead of going blank', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const Broken = () => { throw new Error('boom') }
    render(<ErrorBoundary><Broken /></ErrorBoundary>)
    expect(screen.getByRole('alert').textContent).toContain('boom')
    log.mockRestore()
  })
  it('shows code and paths in the console font and keeps every character', () => {
    const text = '**Rule:** set `precipMm` in src/app.ts\n- done'
    show({ items: [item({ text })] })
    const box = messages()[0]!.querySelector('.text')!
    expect([...box.querySelectorAll('code')].map((c) => c.textContent)).toEqual(['precipMm', 'src/app.ts'])
    expect(box.querySelector('b')!.textContent).toBe('Rule:')
    expect(box.textContent).toBe(text)
  })
  it('hides a secret inside code marks', () => {
    show({ items: [item({ text: 'use `password=hunter2secret` and **token: abc12345678**' })] })
    expect(document.body.textContent).not.toMatch(/hunter2secret|abc12345678/)
    expect(screen.getAllByRole('button', { name: /show hidden/i })).toHaveLength(2)
  })
  it('puts a heading between days and no time on date-only notes', () => {
    show({ items: [{ ...noteToYou('news-liaison'), dateOnly: true, at: new Date(2026, 0, 1).toISOString() }, item({ at: new Date(2026, 0, 2, 9, 5).toISOString() })] })
    expect(screen.getAllByRole('heading', { level: 2, name: /January/ })).toHaveLength(2)
    expect(messages().map((m) => m.querySelector('time')?.textContent ?? '')).toEqual(['', '09:05'])
  })
  it('filters by type and by conversation', async () => {
    show({ items: [item({ text: 'one' }), update('admin-worker', 'two')] })
    await userEvent.click(screen.getByRole('button', { name: 'Updates' }))
    expect(messages()).toHaveLength(1)
    await userEvent.click(screen.getByRole('button', { name: 'Worker updates' }))
    expect(messages()).toHaveLength(0)
    expect(screen.getByText(/No messages match/)).toBeTruthy()
  })
  describe('following', () => {
    const first = item({ text: 'one' })
    const begin = () => {
      const rerender = show({ items: [first] })
      const box = document.querySelector('.scroll') as HTMLElement
      Object.defineProperties(box, { scrollHeight: { value: 2000, configurable: true }, clientHeight: { value: 500 } })
      const scrollTo = (top: number) => { box.scrollTop = top; fireEvent.scroll(box) }
      scrollTo(1500)
      return { rerender, box, scrollTo }
    }
    const follow = () => screen.queryByRole('button', { name: /^Follow/ })

    it('goes to each new message while following, also during the scroll animation', () => {
      const { rerender, box, scrollTo } = begin()
      expect(follow()).toBeNull()
      Object.defineProperty(box, 'scrollHeight', { value: 3000, configurable: true })
      rerender({ items: [first, item({ text: 'two' })] })
      expect(box.scrollTop).toBe(3000)
      scrollTo(1600)
      scrollTo(1700)
      expect(follow()).toBeNull()
    })
    it('stops when scrolled up and continues after "Follow"', async () => {
      const { rerender, box, scrollTo } = begin()
      scrollTo(100)
      expect(follow()!.textContent).toBe('Follow ↓')
      const two = item({ text: 'two' })
      rerender({ items: [first, two] })
      expect(box.scrollTop).toBe(100)
      expect(follow()!.textContent).toBe('Follow ↓ 1 new')
      await userEvent.click(follow()!)
      expect(box.scrollTop).toBe(2000)
      expect(follow()).toBeNull()
      Object.defineProperty(box, 'scrollHeight', { value: 2600, configurable: true })
      rerender({ items: [first, two, item({ text: 'three' })] })
      expect(box.scrollTop).toBe(2600)
    })
    it('follows again when scrolled back to the bottom by hand', () => {
      const { scrollTo } = begin()
      scrollTo(100)
      scrollTo(1500)
      expect(follow()).toBeNull()
    })
    it('animates only messages that arrive later', () => {
      const { rerender } = begin()
      expect(document.querySelectorAll('.arriving')).toHaveLength(0)
      rerender({ items: [first, item({ text: 'two' })] })
      expect([...document.querySelectorAll('.arriving')].map((e) => e.querySelector('.text')!.textContent)).toEqual(['two'])
    })
  })
  it('says when the connection is lost and shows warnings', () => {
    show({ warnings: ['Something odd'] }, false)
    expect(screen.getByText(/Reconnecting/)).toBeTruthy()
    expect(screen.getByText('Something odd')).toBeTruthy()
  })
  it('creates a conversation with one or more chosen people', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ id: 'new' }), { status: 201 }))
    vi.stubGlobal('fetch', fetch)
    show()
    await userEvent.click(screen.getByRole('button', { name: '+ New conversation' }))
    const dialog = within(screen.getByRole('dialog'))
    const create = dialog.getByRole<HTMLButtonElement>('button', { name: 'Create conversation' })
    expect(create.disabled).toBe(true)
    await userEvent.click(dialog.getByRole('button', { name: /Robin L Admin/ }))
    expect(create.disabled).toBe(false)
    expect(dialog.getByLabelText<HTMLInputElement>('Name').value).toBe('Robin L Admin')
    await userEvent.click(dialog.getByRole('button', { name: /Sam W News/ }))
    expect((dialog.getByLabelText('Name') as HTMLInputElement).value).toBe('Robin L Admin and Sam W News')
    await userEvent.click(dialog.getByRole('button', { name: 'Create conversation' }))
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/api/conversations')
    expect(JSON.parse(String(init.body))).toEqual({ name: 'Robin L Admin and Sam W News', members: ['admin-liaison', 'news-worker'], updates: 'none' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  it('renames a ready-made group, but can’t delete it', async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetch)
    show()
    expect(screen.queryByRole('button', { name: 'Edit conversation' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Liaisons' }))
    await userEvent.click(screen.getByRole('button', { name: 'Edit conversation' }))
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(fetch).toHaveBeenCalledWith('/api/conversations/liaisons', expect.objectContaining({ method: 'PATCH' }))
  })
})
