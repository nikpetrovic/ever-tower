// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Item } from '../../src/shared/types.ts'
import { Tower } from '../../src/web/App.tsx'
import { item, noteToYou, reply, towerState } from '../items.ts'

const long = `Which colour? ${'word '.repeat(60)}`
const note = (text: string, forYou: Item['forYou'], from = 'news-liaison'): Item => ({ ...noteToYou(from, text), forYou })
const show = (...items: Item[]) => render(<Tower state={towerState({ items })} connected reload={async () => {}} />)
const click = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }))
const panel = () => within(screen.getByRole('complementary', { name: 'To you' }))
beforeEach(() => localStorage.clear())
afterEach(cleanup)

describe('short messages', () => {
  it('show the summary first and the exact text on request', async () => {
    show(item({ text: long, summary: 'About colours' }))
    const text = () => screen.getByRole('article').querySelector('.text')!.textContent
    expect(text()).toBe('About colours')
    await click('Show all')
    expect(text()).toBe(long)
    await click('Show less')
    expect(text()).toBe('About colours')
  })
  it('have no button when everything is visible', () => {
    show(item({ text: 'Short.' }))
    expect(screen.queryByRole('button', { name: 'Show all' })).toBeNull()
  })
})

describe('to you', () => {
  it('marks open notes in the list and in the panel, and says why the others need nothing', () => {
    show(note('Old version', 'replaced'), note('Open one', 'open'), note('Finished', 'done'), item())
    expect(screen.getAllByRole('article').map((a) => a.classList.contains('for-you'))).toEqual([false, true, false, false])
    const labels = (selector: string) => [...document.querySelectorAll(selector)].map((e) => [...e.querySelectorAll('.label')].map((l) => l.textContent))
    expect(labels('article')).toEqual([['Replaced'], ['For you'], ['Done'], []])
    expect(labels('.to-you .note')).toEqual([['Done'], ['For you']])
  })
  const notes = () => [...screen.getByRole('complementary', { name: 'To you' }).querySelectorAll('.note')].map((n) => n.querySelector('.text')!.textContent)
  it('reads like a chat, newest at the bottom, with finished notes folded away at the top', () => {
    show(note('Newer', 'open'), { ...note('Older', 'open'), at: '2026-01-01T10:00:00.000Z' }, note('Finished', 'done'), note('Old version', 'replaced'), item({ text: 'Not mine' }))
    expect(notes()).toEqual(['Finished', 'Older', 'Newer'])
    expect(panel().getByText('Done (1)').closest('details')!.open).toBe(false)
  })
  it('keeps your messages and the direct answers to them together', () => {
    const answer = { ...item({ from: 'news-liaison', to: { type: 'you' }, text: 'I agree' }), forYou: 'done' as const, at: '2026-01-02T10:02:00.000Z' }
    show({ ...reply('news-liaison', 'Do it'), at: '2026-01-02T10:01:00.000Z' }, answer)
    expect(notes()).toEqual(['Do it', 'I agree'])
    expect(panel().queryByText(/^Done \(/)).toBeNull()
  })
  it('follows the newest message until you scroll up', async () => {
    const items = [note('One', 'open')]
    const { rerender } = show(...items)
    const log = panel().getByRole('log', { name: 'Messages for you' })
    Object.defineProperties(log, { scrollHeight: { configurable: true, value: 1000 }, clientHeight: { configurable: true, value: 300 } })
    const arrive = (text: string) => { items.push(note(text, 'open')); rerender(<Tower state={towerState({ items: [...items] })} connected reload={async () => {}} />) }
    arrive('Two')
    expect(log.scrollTop).toBe(1000)
    fireEvent.scroll(log)
    log.scrollTop = 200
    fireEvent.scroll(log)
    arrive('Three')
    expect(log.scrollTop).toBe(200)
    await userEvent.click(panel().getByRole('button', { name: 'Follow ↓ 1 new' }))
    expect(log.scrollTop).toBe(1000)
  })
  it('shows the time of each message, and the date once before the first message of a day', () => {
    const on = (day: number, hour: number, text: string) => ({ ...note(text, 'open'), at: new Date(2026, 0, day, hour, 5).toISOString() })
    show(on(2, 9, '2026-01-02 One'), on(2, 14, 'Two'), on(3, 8, '2026-01-02 Older date'))
    const log = panel().getByRole('log')
    expect([...log.querySelectorAll('.day, time')].map((e) => e.textContent)).toEqual(['Friday, 2 January 2026', '09:05', '14:05', 'Saturday, 3 January 2026', '08:05'])
    expect(notes()).toEqual(['One', 'Two', '2026-01-02 Older date'])
  })
  it('can be closed and opened again, and remembers it', async () => {
    show(note('Open one', 'open'))
    await click('To you (1)')
    expect(screen.queryByRole('complementary', { name: 'To you' })).toBeNull()
    cleanup()
    show(note('Open one', 'open'))
    expect(screen.queryByRole('complementary', { name: 'To you' })).toBeNull()
    await click('To you (1)')
    expect(panel().getByText('Open one')).toBeTruthy()
  })
  it('says so when nothing is waiting', () => {
    show()
    expect(panel().getByText(/Nothing is waiting for you/)).toBeTruthy()
  })
  it('jumps to the message in the list, whatever is chosen there', async () => {
    show(note('Open one', 'open'), item({ text: 'other' }))
    await click('Within a repo')
    await click('Liaisons')
    await click('Windows')
    await userEvent.click(panel().getByRole('button', { name: 'Show in list' }))
    expect(screen.getByRole('heading', { level: 1, name: 'Everything' })).toBeTruthy()
    expect(document.querySelector('.target')!.textContent).toContain('Open one')
    expect(screen.getByRole('button', { name: /^Follow/ })).toBeTruthy()
  })
})
