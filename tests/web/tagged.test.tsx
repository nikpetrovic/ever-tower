// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Item, Outgoing } from '../../src/shared/types.ts'
import { Tower } from '../../src/web/App.tsx'
import { item, reply, towerState } from '../items.ts'

const text = 'Hi @Nora L News and @Sam W News, look at this.'
const copies = (o: Partial<Outgoing> = {}): Item[] => ['news-liaison', 'news-worker'].map((to) => ({ ...reply(to, text, { state: 'read', ...o }), id: `m:${to}` }))
const show = (items: Item[]) => render(<Tower state={towerState({ items })} connected reload={async () => {}} />)
const panel = () => within(screen.getByRole('complementary', { name: 'To you' }))
beforeEach(() => localStorage.clear())
afterEach(cleanup)

describe('a message that tags several agents', () => {
  it('is in the panel once, with everyone who got it', () => {
    show(copies())
    expect(panel().getAllByText(/look at this/)).toHaveLength(1)
    expect(panel().getByText(/to Nora L News and Sam W News/)).toBeTruthy()
    expect(panel().getByText('Read by 2 of 2')).toBeTruthy()
  })
  it('is found with "Show in list"', async () => {
    show(copies())
    await userEvent.click(panel().getByRole('button', { name: 'Show in list' }))
    expect(screen.getByRole('main').querySelector('.target')?.textContent).toContain('look at this')
  })
  it('keeps its words when it is written again', async () => {
    show([copies()[0]!, copies({ state: 'failed', reason: null })[1]!])
    await userEvent.click(panel().getByRole('button', { name: 'Write again' }))
    expect(panel().getByLabelText<HTMLTextAreaElement>(/message/i, { selector: 'textarea' }).value).toBe(text)
  })
})

describe('tags in a message', () => {
  const main = () => within(screen.getByRole('main'))
  it('are links to the profile, and the text stays the same', async () => {
    show([item({ text })])
    expect(screen.getByRole('article').querySelector('.text')!.textContent).toBe(text)
    await userEvent.click(main().getByRole('button', { name: '@Nora L News' }))
    expect(screen.getByRole('complementary', { name: /Nora L News/ })).toBeTruthy()
  })
  it('for everyone stand out too; other words, addresses and code don’t', () => {
    show([item({ text: '@all see @nobody, a@Nora L News and `@Sam W News`' })])
    expect([...screen.getByRole('article').querySelectorAll('.text .tagged')].map((e) => e.textContent)).toEqual(['@all'])
  })
})
