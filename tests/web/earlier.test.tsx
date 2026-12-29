// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ComponentProps } from 'react'
import type { Item } from '../../src/shared/types.ts'
import { MessageList } from '../../src/web/MessageList.tsx'
import { savePlace } from '../../src/web/place.ts'
import { item } from '../items.ts'

const many = (count: number): Item[] => Array.from({ length: count }, (_, i) => ({ ...item({ text: `m${i}` }), id: `m${i}`, at: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString() }))
const list = (items: Item[], more: Partial<ComponentProps<typeof MessageList>> = {}) => <MessageList items={items} render={(i) => i.text} {...more} />
const shown = () => [...document.querySelectorAll<HTMLElement>('[data-id]')].map((e) => e.dataset.id)
const button = () => screen.queryByRole('button', { name: /^Show earlier messages/ })
const open = (items: Item[], id: string): Item[] => items.map((i) => (i.id === id ? { ...i, forYou: 'open' } : i))

beforeEach(() => localStorage.clear())
afterEach(cleanup)

describe('earlier messages', () => {
  it('has no button when everything is shown', () => {
    render(list(many(100)))
    expect(shown()).toHaveLength(100)
    expect(button()).toBeNull()
  })
  it('shows the newest 100, and 100 more with each click', async () => {
    render(list(many(250)))
    expect(shown()).toHaveLength(100)
    expect(shown().at(-1)).toBe('m249')
    expect(button()!.textContent).toBe('Show earlier messages (150)')
    await userEvent.click(button()!)
    expect(shown()[0]).toBe('m50')
    await userEvent.click(button()!)
    expect(shown()).toHaveLength(250)
    expect(button()).toBeNull()
    // The pressed button is gone, so the keyboard goes on in the list.
    expect(document.activeElement).toBe(screen.getByRole('log'))
  })
  it('has a day above the first message that is shown', () => {
    render(list(many(250)))
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(1)
  })
  it('doesn’t take old messages away when new ones come', () => {
    const view = render(list(many(150)))
    view.rerender(list(many(180)))
    expect(shown()[0]).toBe('m50')
    expect(shown()).toHaveLength(130)
  })
  it('always shows a question that is still open, and keeps the list after the answer', () => {
    const view = render(list(open(many(250), 'm20')))
    expect(shown()[0]).toBe('m20')
    expect(shown()).toHaveLength(230)
    view.rerender(list(many(250)))
    expect(shown()[0]).toBe('m20')
  })
  it('shows what the reader has to answer, by the rule of the view', () => {
    render(list(many(250), { waitsFor: (i) => i.id === 'm30' }))
    expect(shown()[0]).toBe('m30')
  })
  it('goes back to where the reader was', () => {
    savePlace('here', { id: 'm60', at: many(61)[60]!.at, offset: 0 })
    render(list(many(250), { placeKey: 'here' }))
    expect(shown()[0]).toBe('m60')
  })
  it('stays short when the reader was at the end', () => {
    savePlace('here', { id: 'm10', at: many(11)[10]!.at, offset: 0, end: true })
    render(list(many(250), { placeKey: 'here' }))
    expect(shown()[0]).toBe('m150')
  })
  it('shows a message that is opened from somewhere else, and keeps it', () => {
    const view = render(list(many(250)))
    view.rerender(list(many(250), { target: 'm5' }))
    expect(shown()[0]).toBe('m5')
    view.rerender(list(many(250), { target: null }))
    expect(shown()[0]).toBe('m5')
  })
  it('shows the message that is being answered', () => {
    render(list(many(250), { answering: 'm7' }))
    expect(shown()[0]).toBe('m7')
  })
})
