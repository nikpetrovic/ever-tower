// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Item } from '../../src/shared/types.ts'
import { Tower } from '../../src/web/App.tsx'
import { item, noteToYou, towerState } from '../items.ts'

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
  it('marks only open notes in the list', () => {
    show(note('Open one', 'open'), note('Finished', 'done'), item())
    expect(screen.getAllByRole('article').map((a) => a.classList.contains('for-you'))).toEqual([true, false, false])
    expect(screen.getAllByText('★ For you')).toHaveLength(1)
  })
  it('lists open notes, newest first, and folds finished ones away', () => {
    show({ ...note('Older', 'open'), at: '2026-01-01T10:00:00.000Z' }, note('Newer', 'open'), note('Finished', 'done'), note('Old version', 'replaced'), item({ text: 'Not mine' }))
    expect(panel().getAllByRole('listitem', { hidden: true }).map((li) => li.querySelector('.text')!.textContent)).toEqual(['Newer', 'Older', 'Finished'])
    expect(panel().getByText('Done (1)').closest('details')!.open).toBe(false)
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
