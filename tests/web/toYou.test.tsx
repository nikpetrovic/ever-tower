// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Item } from '../../src/shared/types.ts'
import { Tower } from '../../src/web/App.tsx'
import { closing, item, noteToYou, reply, towerState } from '../items.ts'

const long = `Which colour? ${'word '.repeat(60)}`
const note = (text: string, forYou: Item['forYou'], from = 'news-liaison'): Item => ({ ...noteToYou(from, text), forYou })
const show = (...items: Item[]) => render(<Tower state={towerState({ items })} connected reload={async () => {}} />)
const click = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }))
const panel = () => within(screen.getByRole('complementary', { name: 'To you' }))
beforeEach(() => { localStorage.clear(); localStorage.setItem('suggestions', 'off') })
afterEach(cleanup)

describe('short messages', () => {
  it('show the summary first and the exact text on request', async () => {
    show(item({ text: long, summary: 'About colours' }))
    const text = () => screen.getByRole('article').querySelector('.text')!.textContent
    expect(text()).toBe('About colours')
    await click('Show more')
    expect(text()).toBe(long)
    await click('Show less')
    expect(text()).toBe('About colours')
  })
  it('have no button when everything is visible', () => {
    show(item({ text: 'Short.' }))
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull()
  })
})

describe('the width of the menu', () => {
  const edge = () => screen.getByRole('separator', { name: 'Width of the menu' })
  const width = () => Number(edge().getAttribute('aria-valuenow'))
  const drag = (from: number, to: number) => {
    fireEvent.pointerDown(edge(), { button: 0, clientX: from, pointerId: 1 })
    fireEvent.pointerMove(edge(), { clientX: to, pointerId: 1 })
    fireEvent.pointerUp(edge(), { clientX: to, pointerId: 1 })
  }
  beforeEach(() => { Object.assign(window, { innerWidth: 1440 }) })
  it('follows its right edge, and is remembered', () => {
    const { unmount } = show()
    expect(width()).toBe(290)
    drag(290, 400)
    expect(width()).toBe(400)
    expect(document.querySelector<HTMLElement>('.app')!.style.getPropertyValue('--menu-chosen')).toBe('400px')
    unmount()
    show()
    expect(width()).toBe(400)
  })
  it('stays between its limits, and leaves room for the panel on the right', () => {
    show()
    drag(290, 1300)
    expect(width()).toBe(520)
    expect(panel().getByRole('separator', { name: 'Width of the panel' }).getAttribute('aria-valuemax')).toBe('496')
    drag(520, 0)
    expect(width()).toBe(200)
  })
  it('can be changed with the arrow keys, and goes back with a double click', async () => {
    show()
    edge().focus()
    await userEvent.keyboard('{ArrowRight}{ArrowRight}{ArrowLeft}')
    expect(width()).toBe(310)
    await userEvent.dblClick(edge())
    expect(width()).toBe(290)
  })
})

describe('the width of the panel', () => {
  const edge = () => panel().getByRole('separator', { name: 'Width of the panel' })
  const width = () => screen.getByRole('complementary', { name: 'To you' }).style.width
  const drag = (from: number, to: number) => {
    fireEvent.pointerDown(edge(), { button: 0, clientX: from, pointerId: 1 })
    fireEvent.pointerMove(edge(), { clientX: to, pointerId: 1 })
    fireEvent.pointerUp(edge(), { clientX: to, pointerId: 1 })
  }
  beforeEach(() => { Object.assign(window, { innerWidth: 1440 }) })
  it('follows the edge when it is dragged, and is remembered', () => {
    const { unmount } = show()
    expect(width()).toBe('340px')
    drag(1100, 1000)
    expect(width()).toBe('440px')
    fireEvent.pointerMove(edge(), { clientX: 700, pointerId: 1 })
    expect(width()).toBe('440px')
    unmount()
    show()
    expect(width()).toBe('440px')
  })
  it('leaves room for the messages, and never gets too narrow to read', () => {
    show()
    drag(1100, 0)
    expect(width()).toBe('726px')
    drag(600, 1440)
    expect(width()).toBe('280px')
  })
  it('can be changed with the arrow keys, and goes back with a double click', async () => {
    show()
    edge().focus()
    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}{ArrowRight}')
    expect(width()).toBe('360px')
    expect(edge().getAttribute('aria-valuenow')).toBe('360')
    await userEvent.dblClick(edge())
    expect(width()).toBe('340px')
  })
  it('is shared with the details of an agent, in both directions', async () => {
    show()
    drag(1100, 1000)
    const open = () => userEvent.click(screen.getAllByRole('button', { name: /Alex W Admin/ })[0]!)
    await open()
    const details = () => screen.getByRole('complementary', { name: 'Profile of Alex W Admin' })
    expect(details().style.width).toBe('440px')
    const its = within(details()).getByRole('separator', { name: 'Width of the panel' })
    its.focus()
    await userEvent.keyboard('{ArrowLeft}')
    expect(details().style.width).toBe('460px')
    await userEvent.click(within(details()).getByRole('button', { name: 'Close' }))
    expect(width()).toBe('460px')
    // Also the width it had when it was last open.
    await userEvent.click(panel().getByRole('button', { name: 'Close' }))
    await open()
    expect(details().style.width).toBe('460px')
  })
  it('ignores a broken stored value', () => {
    localStorage.setItem('toYouWidth', 'wide')
    show()
    expect(width()).toBe('340px')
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
  it('shows your own picture next to your messages, or a letter without one', () => {
    const mine = () => [...document.querySelectorAll('.mine')].map((m) => m.querySelector('.face')!)
    const { rerender } = show(reply('news-liaison', 'Do it'))
    expect(mine().map((f) => f.textContent)).toEqual(['Y', 'Y'])
    rerender(<Tower state={towerState({ items: [reply('news-liaison', 'Do it')], yourPhoto: '/photos/you.png?v=1' })} connected reload={async () => {}} />)
    expect(mine().map((f) => f.querySelector('img')?.getAttribute('src'))).toEqual(['/photos/you.png?v=1', '/photos/you.png?v=1'])
  })
  it('keeps your messages and the direct answers to them together', () => {
    const answer = { ...item({ from: 'news-liaison', to: { type: 'you' }, text: 'I agree' }), forYou: 'done' as const, at: '2026-01-02T10:02:00.000Z' }
    show({ ...reply('news-liaison', 'Do it'), at: '2026-01-02T10:01:00.000Z' }, answer)
    expect(notes()).toEqual(['Do it', 'I agree'])
    expect(panel().queryByText(/^Done \(/)).toBeNull()
  })
  it('goes to every new message, also after scrolling up', async () => {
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

describe('a panel with open questions', () => {
  const states = [{ personId: 'news-liaison', status: 'idle' as const, sessions: ['L'], consoles: [{ name: 'L', status: 'idle' as const, attachId: null }] }]
  const at = (minute: number) => new Date(Date.UTC(2026, 0, 2, 10, minute)).toISOString()
  const question = (n: number, forYou: Item['forYou'] = 'open'): Item => ({ ...noteToYou('news-liaison', `Question ${n}`), id: `q${n}`, at: at(n), forYou })
  const info = (n: number): Item => ({ ...closing('news-worker', `Info ${n}`), id: `n${n}`, at: at(n) })
  const answer = (to: string, n: number): Item => ({ ...reply('news-liaison', 'Yes', { answers: to }), id: `r${n}`, at: at(n) })
  const tower = (items: Item[]) => <Tower state={towerState({ items, states })} connected reload={async () => {}} />
  const log = () => panel().getByRole('log', { name: 'Messages for you' })
  /** Every message is 100 high, and 200 fit in the panel. */
  const fake = (name: string, get: (this: HTMLElement) => number) => vi.spyOn(HTMLElement.prototype, name as 'offsetTop', 'get').mockImplementation(get)
  const all = (e: HTMLElement) => [...e.closest('[role="log"]')?.querySelectorAll('[data-id]') ?? []]
  beforeEach(() => {
    fake('offsetTop', function () { return all(this).indexOf(this) * 100 })
    fake('offsetHeight', function () { return this.dataset.id ? 100 : 0 })
    for (const [name, get] of [['clientHeight', () => 200], ['scrollHeight', function (this: HTMLElement) { return all(this).length * 100 }]] as const) {
      vi.spyOn(Element.prototype, name, 'get').mockImplementation(get as () => number)
    }
  })
  afterEach(() => { vi.restoreAllMocks() })
  const position = () => log().scrollTop
  const scrollTo = (top: number) => { fireEvent.wheel(log()); log().scrollTop = top; fireEvent.scroll(log()) }

  it('opens at the first one, and says how many messages are below', () => {
    render(tower([info(0), info(1), question(2), info(3), info(4), info(5)]))
    expect(position()).toBe(200)
    expect(panel().getByRole('button', { name: '↓ 2 more below' }).textContent).toBe('↓ 2')
  })
  it('stays there when messages arrive, also after looking at the end', async () => {
    const items = [info(0), question(1), info(2), info(3)]
    const { rerender } = render(tower(items))
    rerender(tower([...items, info(4), question(5)]))
    expect(position()).toBe(100)
    await userEvent.click(panel().getByRole('button', { name: '↓ 3 more below' }))
    expect(position()).toBe(600)
    log().scrollTop = 400
    fireEvent.scroll(log())
    expect(panel().queryByRole('button', { name: /below/ })).toBeNull()
    rerender(tower([...items, info(4), question(5), info(6)]))
    expect(position()).toBe(400)
    expect(panel().getByRole('button', { name: '↓ 1 more below' })).toBeTruthy()
  })
  it('goes on to new messages when the open question is out of sight', () => {
    const items = [question(0), info(1), info(2), info(3), info(4)]
    const { rerender } = render(tower(items))
    rerender(tower([...items, info(5)]))
    expect(position()).toBe(0)
    scrollTo(400)
    rerender(tower([...items, info(5), info(6)]))
    expect(position()).toBe(700)
    // Looking around higher up doesn't stop it either.
    scrollTo(200)
    rerender(tower([...items, info(5), info(6), info(7)]))
    expect(position()).toBe(800)
  })
  it('stops at a new question although an old one is still open, and goes on once you have passed it', () => {
    const items = [question(0), info(1), info(2), info(3)]
    const { rerender } = render(tower(items))
    scrollTo(200)
    const more = [...items, question(4), info(5), info(6), info(7)]
    rerender(tower(more))
    expect(position() + 200).toBe(500)
    rerender(tower([...more, info(8)]))
    expect(position() + 200).toBe(500)
    scrollTo(700)
    rerender(tower([...more, info(8), info(9)]))
    expect(position()).toBe(1000)
  })
  it('stops at a question that came while another one was held, and was never seen', () => {
    const items = [info(0), info(1), question(2)]
    const { rerender } = render(tower(items))
    const more = [...items, info(3), info(4), question(5), info(6), info(7)]
    rerender(tower(more))
    scrollTo(0)
    rerender(tower([...more, info(8)]))
    expect(position() + 200).toBe(600)
  })
  it('stays while you are writing an answer', async () => {
    const items = [question(0), info(1), info(2), info(3), info(4)]
    const { rerender } = render(tower(items))
    await userEvent.click(panel().getAllByRole('button', { name: 'Answer' })[0]!)
    scrollTo(200)
    rerender(tower([...items, info(5)]))
    expect(position()).toBe(200)
  })
  it('goes to the next one after an answer, and to the end after the last', () => {
    const { rerender } = render(tower([question(0), info(1), question(2), info(3), info(4)]))
    expect(position()).toBe(0)
    // Finished notes move to the top of the panel, out of the list.
    rerender(tower([question(0, 'done'), info(1), question(2), info(3), info(4), answer('q0', 5)]))
    expect(position()).toBe(0)
    rerender(tower([question(0, 'done'), info(1), question(2, 'done'), info(3), info(4), answer('q0', 5), answer('q2', 6)]))
    expect(position()).toBe(500)
    rerender(tower([info(1), info(3), info(4), info(7), info(8), info(9), info(10)]))
    expect(position()).toBe(700)
  })
  it('moves on when an answer still needs the console, and never back up', () => {
    const items = [question(0), info(1), question(2), info(3)]
    const { rerender } = render(tower(items))
    rerender(tower([...items, answer('q2', 4)]))
    expect(position()).toBe(500)
    rerender(tower([...items, answer('q2', 4), answer('q0', 5)]))
    expect(position()).toBe(100)
  })
  const five = [question(0), info(1), question(2), info(3), info(4), question(5), info(6), info(7), info(8)]
  const settled = (id: string) => five.map((i) => (i.id === id ? { ...i, forYou: 'done' as const } : i))

  it('goes on from the message you scrolled to, also without a direct answer', () => {
    const { rerender } = render(tower(five))
    scrollTo(200)
    rerender(tower(settled('q2')))
    // The finished note has left the list, so everything after it is one place higher.
    expect(position()).toBe(300)
  })
  it('puts the next one right above the text box after an answer, and keeps it there when the list changes', () => {
    const { rerender } = render(tower(five))
    rerender(tower([...five, answer('q0', 9)]))
    // q2 begins at 200 and ends at 300, which is now the lower edge.
    expect(position() + 200).toBe(300)
    rerender(tower([info(-1), ...five, answer('q0', 9)]))
    expect(position() + 200).toBe(400)
  })
  it('stays when a question out of sight is settled elsewhere', () => {
    const { rerender } = render(tower(five))
    scrollTo(600)
    rerender(tower(settled('q0')))
    expect(position()).toBe(600)
  })
  it('does not move a second time when an answer is confirmed later', () => {
    const { rerender } = render(tower(five))
    rerender(tower([...five, answer('q0', 9)]))
    expect(position()).toBe(100)
    scrollTo(50)
    rerender(tower([...settled('q0'), answer('q0', 9)]))
    expect(position()).toBe(50)
  })
  describe('after a refresh', () => {
    const reopen = (items: Item[]) => { cleanup(); render(tower(items)) }
    it('shows the message you were looking at, at the same height', () => {
      render(tower(five))
      scrollTo(330)
      reopen([...five, question(9)])
      expect(position()).toBe(330)
    })
    it('shows the next message when that one has left the list', () => {
      render(tower(five))
      scrollTo(200)
      reopen(settled('q2'))
      expect(position()).toBe(200)
      expect(all(log().querySelector('[data-id]')!)[2]!.getAttribute('data-id')).toBe('n3')
    })
    it('goes on to new messages, also when you had scrolled up', () => {
      const items = [info(0), info(1), info(2), info(3), info(4)]
      render(tower(items))
      scrollTo(300)
      scrollTo(100)
      cleanup()
      const { rerender } = render(tower(items))
      expect(position()).toBe(100)
      rerender(tower([...items, info(5)]))
      expect(position()).toBe(600)
    })
    it('opens at the end, or at a new question, when you were following', () => {
      const items = [info(0), info(1), info(2), info(3), info(4)]
      render(tower(items))
      scrollTo(100)
      scrollTo(300)
      reopen([...items, info(5)])
      expect(position()).toBe(600)
      reopen([...items, question(5), info(6), info(7)])
      expect(position()).toBe(500)
    })
    it('opens at the end, and not at an old question, when you were at the end', () => {
      const items = [question(0), info(1), info(2), info(3)]
      render(tower(items))
      scrollTo(200)
      reopen([...items, info(4)])
      expect(position()).toBe(500)
    })
    it('ignores a broken entry', () => {
      localStorage.setItem('toYouPlace', '{"id":5}')
      render(tower(five))
      expect(position()).toBe(0)
    })
  })
  it('stops at a question that arrives while following', () => {
    const items = [info(0), info(1), info(2)]
    const { rerender } = render(tower(items))
    expect(position()).toBe(300)
    rerender(tower([...items, question(3), info(4), info(5), info(6)]))
    expect(position() + 200).toBe(400)
  })
  it('goes on when a question is put aside, which can be undone', async () => {
    const fetched = vi.fn(async (_url: string, _request: RequestInit) => new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetched)
    const { rerender } = render(tower([question(0), info(1), question(2), info(3)]))
    await userEvent.click(panel().getAllByRole('button', { name: 'Not needed' })[0]!)
    expect(fetched.mock.calls[0]).toMatchObject(['/api/items/q0/aside', { method: 'PUT' }])
    rerender(tower([{ ...question(0, 'done'), aside: true }, info(1), question(2), info(3)]))
    expect(position()).toBe(0)
    await userEvent.click(panel().getByText('Done (1)'))
    await userEvent.click(panel().getByRole('button', { name: 'Still needed' }))
    expect(fetched.mock.calls[1]).toMatchObject(['/api/items/q0/aside', { method: 'DELETE' }])
    fetched.mockRejectedValueOnce(new TypeError('x'))
    await userEvent.click(panel().getByRole('button', { name: 'Not needed' }))
    expect(panel().getByRole('alert').textContent).toMatch(/did not work/)
    vi.unstubAllGlobals()
  })
  it('is not held by a question whose session is closed', () => {
    const { rerender } = render(tower([{ ...question(0), from: { type: 'person', personId: 'admin-liaison' } }, info(1), info(2)]))
    expect(position()).toBe(300)
    rerender(tower([{ ...question(0), from: { type: 'person', personId: 'admin-liaison' } }, info(1), info(2), info(3)]))
    expect(position()).toBe(400)
  })
})

describe('your own messages', () => {
  const words = 'Start with the first part, and leave the second one for later. '.repeat(4).trim()
  const mine = (text: string): Item => ({ ...reply('news-liaison', text), id: 'mine', at: new Date(Date.UTC(2026, 0, 3)).toISOString() })
  const main = () => within(screen.getByRole('main'))
  it('show what you wrote, and not only the question', () => {
    show(mine(`> Which part first?\n\n${words}`))
    expect(panel().getByText(words)).toBeTruthy()
    expect(main().getByText(words)).toBeTruthy()
  })
  it('are still shortened when they are very long, with your own words first', () => {
    show(mine(`> Which part first?\n\nBegin here. ${words} ${words} ${words}`))
    expect(panel().getByText(/^Begin here\./)).toBeTruthy()
    expect(panel().getByRole('button', { name: 'Show more' })).toBeTruthy()
  })
  it('stay in the main section when a type of message is turned off', async () => {
    show(mine('Go on'), item({ text: 'Between agents' }))
    for (const name of ['Within a repo', 'Between repos']) await userEvent.click(main().getByRole('button', { name }))
    expect(main().queryByText('Between agents')).toBeNull()
    expect(main().getByText('Go on')).toBeTruthy()
  })
  it('are repeated above the text box after sending, until you write again', async () => {
    const before = [note('Which colour?', 'open')]
    const { rerender } = show(...before)
    const sent = () => panel().queryByRole('status', { name: 'Your last message' })
    expect(sent()).toBeNull()
    rerender(<Tower state={towerState({ items: [...before, mine('> Which colour?\n\nBlue')] })} connected reload={async () => {}} />)
    expect(sent()!.textContent).toBe('You to Nora L News: Blue')
    await userEvent.type(panel().getByRole('combobox'), 'x')
    expect(sent()).toBeNull()
  })
})
