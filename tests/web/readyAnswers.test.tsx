// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Item, PersonState } from '../../src/shared/types.ts'
import { Tower } from '../../src/web/App.tsx'
import { closing, reply, towerState } from '../items.ts'

const console = (name: string) => ({ name, status: 'idle' as const, attachId: null })
const states = (...names: string[]): PersonState[] => [{ personId: 'news-worker', status: 'idle', sessions: names, consoles: names.map(console) }]
const long = `${'Built it with care. '.repeat(30)}\n\nShould the card stay?`
const question = { ...closing('news-worker', 'Built.\n\nShould the card stay?', { forYou: 'open' }), id: 'q', sessionId: undefined }
const show = (items: Item[] = [question], s = states('Rain')) => render(<Tower state={towerState({ items, states: s })} connected reload={async () => {}} />)
const panel = () => within(screen.getByRole('complementary', { name: 'To you' }))
const box = () => panel().getByRole<HTMLTextAreaElement>('combobox', { name: 'Message' })
const yes = () => panel().getByRole('button', { name: 'Yes' })
let fetched: ReturnType<typeof vi.fn<(url: string, request: RequestInit) => Promise<Response>>>
const sent = (n = 0) => JSON.parse(String(fetched.mock.calls[n]![1].body))
beforeEach(() => {
  localStorage.clear(); localStorage.setItem('suggestions', 'off')
  fetched = vi.fn(async () => Response.json({}))
  vi.stubGlobal('fetch', fetched)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('sends the answer with one click, and keeps what is being written', async () => {
  show()
  await userEvent.type(box(), '@Alex W Admin hello')
  await userEvent.click(yes())
  expect(fetched).toHaveBeenCalledTimes(1)
  expect(fetched.mock.calls[0]![0]).toBe('/api/messages')
  expect(sent()).toMatchObject({ to: [{ personId: 'news-worker', session: 'Rain' }], text: '> Should the card stay?\n\nYes', urgent: false, answers: 'q', audience: null })
  expect(box().value).toBe('@Alex W Admin hello')
})
describe('a long message', () => {
  /** Reports what is on the screen, like a browser. */
  let seen: (visible: Record<string, boolean>) => void
  beforeEach(() => {
    const watched = new Map<Element, (entries: object[]) => void>()
    vi.stubGlobal('IntersectionObserver', class {
      callback: (entries: object[]) => void
      constructor(callback: (entries: object[]) => void) { this.callback = callback }
      observe(target: Element) { watched.set(target, this.callback) }
      disconnect() { for (const [target, callback] of watched) if (callback === this.callback) watched.delete(target) }
    })
    seen = (visible) => act(() => { for (const [target, callback] of watched) { const part = (target as HTMLElement).dataset.part!; if (part in visible) callback([{ target, isIntersecting: visible[part] }]) } })
  })
  const buttons = () => panel().queryByRole('button', { name: 'Yes' })

  it('has no ready-made answer until it is open, even when its question is visible', async () => {
    show([{ ...question, text: long }])
    seen({ start: true, end: true, all: true })
    expect(panel().getByText(/Should the card stay/)).toBeTruthy()
    expect(buttons()).toBeNull()
    expect(panel().getByText(/Choose “Show more”/)).toBeTruthy()
    await userEvent.click(panel().getByRole('button', { name: 'Show more' }))
    seen({ start: true, end: true, all: true })
    expect(buttons()).toBeTruthy()
  })
  it('needs its beginning and its end to have been on the screen, not at once', async () => {
    show([{ ...question, text: long }])
    await userEvent.click(panel().getByRole('button', { name: 'Show more' }))
    seen({ start: false, end: true, all: true })
    expect(buttons()).toBeNull()
    expect(panel().getByText(/Read the whole message/)).toBeTruthy()
    seen({ start: true, end: false })
    expect(buttons()).toBeTruthy()
    seen({ start: false, end: true })
    expect(buttons()).toBeTruthy()
    // Closed and open again: from the beginning.
    await userEvent.click(panel().getByRole('button', { name: 'Show less' }))
    await userEvent.click(panel().getByRole('button', { name: 'Show more' }))
    seen({ start: false, end: true, all: true })
    expect(buttons()).toBeNull()
  })
  it('starts again when its text changes', async () => {
    const view = show([{ ...question }])
    seen({ start: true, end: true, all: true })
    expect(buttons()).toBeTruthy()
    view.rerender(<Tower state={towerState({ items: [{ ...question, text: 'Should it go?' }], states: states('Rain') })} connected reload={async () => {}} />)
    expect(buttons()).toBeNull()
  })
  it('has a suggested reply only then, and asks nobody for one before', async () => {
    localStorage.clear()
    fetched.mockImplementation(async () => Response.json({ text: 'Keep it.' }))
    show([{ ...question, text: long }])
    await userEvent.click(panel().getByRole('button', { name: 'Show more' }))
    seen({ start: true, end: false, all: true })
    await new Promise((r) => setTimeout(r, 20))
    expect(fetched).not.toHaveBeenCalled()
    seen({ end: true })
    await waitFor(() => expect(box().placeholder).toBe('Keep it.'))
    const lines = () => panel().getByRole('form', { name: 'Write to the agents' }).querySelectorAll('.suggested').length
    expect(lines()).toBe(1)
    // Out of sight, it is gone until the message is back. The line above the box stays, so that nothing moves.
    seen({ all: false })
    expect(lines()).toBe(1)
    expect(panel().getByText(/Read all of/).textContent).toBe('Read all of @Sam W News for a suggestion')
    expect(box().placeholder).not.toBe('Keep it.')
    seen({ all: true })
    expect(box().placeholder).toBe('Keep it.')
    // The question the user chose to answer may be out of sight.
    await userEvent.click(panel().getByRole('button', { name: 'Answer' }))
    seen({ all: false })
    expect(panel().getByRole('group', { name: 'Suggested reply' }).textContent).toContain('Keep it.')
  })
})
it('waits until the whole message is shown when a question is not visible', async () => {
  const text = `${'Built it with care. '.repeat(12)}\n\nIs it red? Is it big? Is it new? Is it safe?`
  show([{ ...question, text }])
  expect(panel().queryByRole('button', { name: 'Yes to all' })).toBeNull()
  expect(panel().getByText(/to answer with one click/)).toBeTruthy()
  await userEvent.click(panel().getByRole('button', { name: 'Show more' }))
  expect(panel().getByRole('button', { name: 'Yes to all' })).toBeTruthy()
  await userEvent.click(panel().getByRole('button', { name: 'Show less' }))
  expect(panel().queryByRole('button', { name: 'Yes to all' })).toBeNull()
})
it('leaves only the way to the console when nothing else counts', () => {
  const ask = (text: string, s = states('Rain')) => { cleanup(); show([{ ...question, text }], s) }
  const button = (name: string) => panel().queryByRole('button', { name })
  ask('Should I merge it?')
  expect([button('Yes'), button('No'), button('Answer')]).toEqual([null, null, null])
  expect(button('Not needed')).toBeTruthy()
  expect(panel().getByText('Answer in the console')).toBeTruthy()
  ask('Should it stay?', [])
  expect(button('Answer')).toBeNull()
  // A part of it can be answered here, in the user's own words.
  ask('1. Which size?\n2. Should I merge it?')
  expect(button('Answer')).toBeTruthy()
})
it('takes a double click as one answer', async () => {
  show()
  await userEvent.dblClick(yes())
  expect(fetched).toHaveBeenCalledTimes(1)
})
it('does not answer a question that has just moved under the pointer', async () => {
  show([question, { ...question, id: 'q2' }])
  const [first, second] = panel().getAllByRole('button', { name: 'Yes' })
  await userEvent.click(first!)
  fireEvent.click(second!)
  expect(fetched).toHaveBeenCalledTimes(1)
})
it('disappears once an answer is on its way, and comes back when it failed', () => {
  const answered = (state: 'sent' | 'failed') => {
    const mine = reply('news-worker', 'Yes', { answers: 'q' })
    return [question, { ...mine, outgoing: { ...mine.outgoing!, state } }]
  }
  show(answered('sent'))
  expect(panel().queryByRole('button', { name: 'Yes' })).toBeNull()
  cleanup()
  show(answered('failed'))
  expect(yes()).toBeTruthy()
})
it('lets you choose the session first when there are several', async () => {
  show([question], states('Rain', 'Sun'))
  await userEvent.click(yes())
  expect(fetched).not.toHaveBeenCalled()
  expect(box().value).toBe('> Should the card stay?\n\nYes')
})
it('says so when it did not work, and tries again as the same message', async () => {
  fetched.mockRejectedValueOnce(new TypeError('x'))
  show()
  await userEvent.click(yes())
  expect(panel().getByRole('alert').textContent).toMatch(/not reachable/)
  await new Promise((r) => setTimeout(r, 650))
  await userEvent.click(yes())
  expect(sent(1).id).toBe(sent(0).id)
})
