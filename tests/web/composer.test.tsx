// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Item, PersonState } from '../../src/shared/types.ts'
import { Tower } from '../../src/web/App.tsx'
import { testConfig } from '../config.ts'
import { noteToYou, reply, towerState } from '../items.ts'

const states: PersonState[] = [
  { personId: 'admin-worker', status: 'offline', sessions: [] },
  { personId: 'admin-liaison', status: 'idle', sessions: ['ever-admin-liaison'] },
  { personId: 'news-liaison', status: 'working', sessions: ['ever-news-liaison'], consoles: [{ name: 'ever-news-liaison', status: 'working', attachId: null }] },
  { personId: 'news-worker', status: 'idle', sessions: ['Build widgets', 'Fix rain'] },
]
const question = { ...noteToYou('news-liaison', 'Pick a colour.'), id: 'note1', forYou: 'open' as const }
const tower = (items: Item[], now = states) => <Tower state={towerState({ items, states: now })} connected reload={async () => {}} />
const show = (...items: Item[]) => render(tower(items))
const panel = () => within(screen.getByRole('complementary', { name: 'To you' }))
const box = () => panel().getByRole<HTMLTextAreaElement>('combobox', { name: 'Message' })
const sendButton = () => panel().getByRole<HTMLButtonElement>('button', { name: 'Send' })
const click = (name: string | RegExp) => userEvent.click(panel().getByRole('button', { name }))
const options = () => [...panel().queryByRole('listbox', { name: 'People' })?.querySelectorAll('[role="option"]') ?? []].map((o) => o.getAttribute('aria-label'))
const fetched = vi.fn<typeof fetch>()
const body = (n = 0) => JSON.parse(String(fetched.mock.calls[n]![1]!.body))

beforeEach(() => { localStorage.clear(); localStorage.setItem('suggestions', 'off'); fetched.mockReset().mockImplementation(async () => new Response(null, { status: 202 })); vi.stubGlobal('fetch', fetched) })
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers() })

describe('tagging', () => {
  it('offers everyone after "@", with keyboard and mouse', async () => {
    show()
    await userEvent.type(box(), '@')
    expect(options()).toEqual([...testConfig.people.map((p) => p.name), 'all'])
    await userEvent.keyboard('l')
    expect(options()).toEqual(['Robin L Admin', 'Nora L News'])
    await userEvent.keyboard('{ArrowDown}{Enter}')
    expect(box().value).toBe('@Nora L News ')
    expect(options()).toEqual([])
    await userEvent.keyboard('and @rob')
    await userEvent.click(panel().getByRole('option', { name: 'Robin L Admin' }))
    expect(box().value).toBe('@Nora L News and @Robin L Admin ')
    expect(document.activeElement).toBe(box())
  })
  it('closes the list with Escape, and stays away from e-mail addresses', async () => {
    show()
    await userEvent.type(box(), 'a@b')
    expect(options()).toEqual([])
    await userEvent.type(box(), ' @')
    await userEvent.keyboard('{Escape}')
    expect(options()).toEqual([])
    expect(box().value).toBe('a@b @')
  })
})

describe('Cancel', () => {
  it('empties the text area, and is only there when there is something to cancel', async () => {
    show()
    expect(panel().queryByRole('button', { name: 'Cancel' })).toBeNull()
    await userEvent.type(box(), 'Never mind')
    await userEvent.click(panel().getByRole('checkbox', { name: 'Urgent' }))
    await click('Cancel')
    expect(box().value).toBe('')
    expect(panel().getByRole<HTMLInputElement>('checkbox', { name: 'Urgent' }).checked).toBe(false)
    expect(document.activeElement).toBe(box())
    expect(panel().queryByRole('button', { name: 'Cancel' })).toBeNull()
    expect(fetched).not.toHaveBeenCalled()
  })
  it('ends an answer, and leaves the question open', async () => {
    show(question)
    await click('Answer')
    await userEvent.keyboard('Blue')
    await click('Cancel')
    expect(box().value).toBe('')
    expect(panel().queryByRole('button', { name: /^Don’t answer/ })).toBeNull()
    expect(panel().getByRole('button', { name: 'Answer' })).toBeTruthy()
  })
  it('takes the last error away too', async () => {
    fetched.mockImplementation(async () => Response.json({ message: 'No luck' }, { status: 409 }))
    show()
    await userEvent.type(box(), 'Hi{Enter}')
    expect(panel().getByRole('alert').textContent).toBe('No luck')
    await click('Cancel')
    expect(panel().queryByRole('alert')).toBeNull()
  })
})

describe('the Enter key', () => {
  it('sends the message, and Shift+Enter starts a new line', async () => {
    show()
    await userEvent.type(box(), '@nora{Enter}one{Shift>}{Enter}{/Shift}two')
    expect(fetched).not.toHaveBeenCalled()
    expect(box().value).toBe('@Nora L News one\ntwo')
    await userEvent.keyboard('{Enter}')
    expect(fetched).toHaveBeenCalledTimes(1)
    expect(body().text).toBe('@Nora L News one\ntwo')
    expect(box().value).toBe('')
  })
  it('with Shift starts a new line even while people are offered', async () => {
    show()
    await userEvent.type(box(), '@rob{Shift>}{Enter}{/Shift}')
    expect(box().value).toBe('@rob\n')
  })
  it('sends nothing when held down after choosing a person', async () => {
    show()
    await userEvent.type(box(), 'hello @rob')
    await userEvent.keyboard('{Enter>3/}')
    expect(fetched).not.toHaveBeenCalled()
    expect(box().value).toBe('hello @Robin L Admin ')
  })
  it('sends nothing while a character is being composed', async () => {
    show()
    await userEvent.type(box(), '@nora{Enter}hello')
    fireEvent.keyDown(box(), { key: 'Enter', isComposing: true })
    fireEvent.keyDown(box(), { key: 'Enter', keyCode: 229 })
    expect(fetched).not.toHaveBeenCalled()
  })
  it('never confirms sending a password; only the button does', async () => {
    show()
    await userEvent.type(box(), '@nora{Enter}password: abc12345678{Enter}{Enter}')
    expect(fetched).not.toHaveBeenCalled()
    await click('Send anyway')
    expect(fetched).toHaveBeenCalledTimes(1)
  })
})

describe('sending', () => {
  it('sends exactly what was typed to everyone tagged', async () => {
    show()
    expect(sendButton().disabled).toBe(true)
    await userEvent.type(box(), 'Hello')
    await userEvent.type(box(), ' @nora{Enter} and @robin{Enter}')
    await click('Send')
    expect(fetched.mock.calls[0]![0]).toBe('/api/messages')
    expect(body()).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/), text: 'Hello @Nora L News  and @Robin L Admin ', urgent: false, answers: null, audience: null,
      to: [{ personId: 'admin-liaison', session: 'ever-admin-liaison' }, { personId: 'news-liaison', session: 'ever-news-liaison' }],
    })
    expect(box().value).toBe('')
  })
  it('answers a note: its author gets it, with the beginning of the note', async () => {
    show(question)
    await click('Answer')
    expect(box().value).toBe('> Pick a colour.\n\n')
    expect(document.activeElement).toBe(box())
    expect(sendButton().disabled).toBe(true)
    await userEvent.keyboard('Blue')
    await click('Send')
    expect(body()).toMatchObject({ text: '> Pick a colour.\n\nBlue', answers: 'note1', to: [{ personId: 'news-liaison' }] })
  })
  it('takes tags only from what you type, never from the quoted note', async () => {
    const receivers = () => within(panel().getByRole('list', { name: 'Receivers' })).getAllByRole('listitem').map((li) => li.querySelector('span')!.textContent)
    show({ ...question, text: 'Ask @Robin L Admin at a@b.example about it.' })
    await click('Answer')
    expect(box().value).toBe('> Ask Robin L Admin at a@b.example about it.\n\n')
    expect(receivers()).toEqual(['Nora L News'])
    await userEvent.keyboard('@rob{Enter}')
    expect(receivers()).toEqual(['Robin L Admin', 'Nora L News'])
  })
  it('keeps what was typed when Answer is clicked, and can drop the answer again', async () => {
    show(question)
    await userEvent.type(box(), 'Blue')
    await click('Answer')
    expect(box().value).toBe('> Pick a colour.\n\nBlue')
    await click('Don’t answer Nora L News')
    expect(box().value).toBe('Blue')
    expect(panel().getByText(/^To everyone/)).toBeTruthy()
  })
  it('does not send to someone who is not running, and says so', async () => {
    show()
    await userEvent.type(box(), '@alex{Enter}hello')
    expect(panel().getByText('Alex W Admin is not running.')).toBeTruthy()
    expect(sendButton().disabled).toBe(true)
  })
  it('wakes someone who is tagged or answered, and says which session before', async () => {
    const asleep = { sessionId: 's-old', name: 'Fix login', lastUsed: '2026-01-02T10:00:00.000Z' }
    render(tower([], states.map((s) => (s.personId === 'admin-worker' ? { ...s, asleep } : s))))
    await userEvent.type(box(), 'hello')
    expect(panel().getByText('Not running: Alex W Admin')).toBeTruthy()
    await userEvent.clear(box())
    await userEvent.type(box(), '@alex{Enter}hello')
    expect(panel().getByText(/Alex W Admin is offline\. Sending wakes them up/).textContent).toContain('“Fix login”, last used 2 Jan')
    await click('Send')
    expect(body().to).toEqual([{ personId: 'admin-worker', session: 'Fix login', wake: 's-old' }])
  })
  it('asks which session when a person has two', async () => {
    show()
    await userEvent.type(box(), '@sam{Enter}hello')
    expect(sendButton().disabled).toBe(true)
    await userEvent.selectOptions(panel().getByRole('combobox', { name: 'Session of Sam W News' }), 'Fix rain')
    await click('Send')
    expect(body().to).toEqual([{ personId: 'news-worker', session: 'Fix rain' }])
  })
  it('never switches to another session when the chosen one closes', async () => {
    const { rerender } = show()
    await userEvent.type(box(), '@sam{Enter}hello')
    await userEvent.selectOptions(panel().getByRole('combobox', { name: 'Session of Sam W News' }), 'Fix rain')
    rerender(tower([], states.map((s) => (s.personId === 'news-worker' ? { ...s, sessions: ['Build widgets'] } : s))))
    expect(sendButton().disabled).toBe(true)
    expect(panel().getByText('“Fix rain” is closed. Choose another session.')).toBeTruthy()
    await userEvent.selectOptions(panel().getByRole('combobox', { name: 'Session of Sam W News' }), 'Build widgets')
    await click('Send')
    expect(body().to).toEqual([{ personId: 'news-worker', session: 'Build widgets' }])
  })
  it('does not take a double click for a yes to sending a password', async () => {
    show()
    await userEvent.type(box(), '@nora{Enter}password: abc12345678')
    await userEvent.dblClick(sendButton())
    expect(fetched).not.toHaveBeenCalled()
    expect(panel().getByRole('button', { name: 'Send anyway' })).toBeTruthy()
  })
  it('keeps what is typed while the message is on its way', async () => {
    let finish!: (r: Response) => void
    fetched.mockImplementation(() => new Promise((done) => { finish = done }))
    show()
    await userEvent.type(box(), '@nora{Enter}hello')
    await click('Send')
    await userEvent.type(box(), ' more')
    await act(async () => finish(new Response(null, { status: 202 })))
    expect(box().value).toBe('@Nora L News hello more')
  })
  it('does not send twice when tried again after opening a profile', async () => {
    fetched.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    show(question)
    await userEvent.type(box(), '@nora{Enter}hello')
    await click('Send')
    await userEvent.click(screen.getAllByRole('button', { name: 'Open profile of Nora L News' })[0]!)
    await userEvent.click(within(screen.getByRole('complementary', { name: 'Profile of Nora L News' })).getByRole('button', { name: 'Close' }))
    await click('Send')
    expect(body(1).id).toBe(body(0).id)
  })
  it('asks before sending something that looks like a password', async () => {
    show()
    await userEvent.type(box(), '@nora{Enter}password: abc12345678')
    await click('Send')
    expect(fetched).not.toHaveBeenCalled()
    expect(panel().getByText(/looks like it contains a password or key/)).toBeTruthy()
    await click('Send anyway')
    expect(fetched).toHaveBeenCalledTimes(1)
  })
  it('keeps the text when sending fails, and does not send twice when tried again', async () => {
    fetched.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    show()
    await userEvent.type(box(), '@nora{Enter}hello')
    await click('Send')
    expect(panel().getByRole('alert').textContent).toMatch(/not reachable/)
    expect(box().value).toBe('@Nora L News hello')
    await click('Send')
    expect(body(1).id).toBe(body(0).id)
    expect(panel().queryByRole('alert')).toBeNull()
  })
  it('counts a changed text as a new message', async () => {
    fetched.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    show()
    await userEvent.type(box(), '@nora{Enter}hello')
    await click('Send')
    await userEvent.type(box(), '!')
    await click('Send')
    expect(body(1).id).not.toBe(body(0).id)
  })
  it('sends once on a double click', async () => {
    let finish!: (r: Response) => void
    fetched.mockImplementation(() => new Promise((done) => { finish = done }))
    show()
    await userEvent.type(box(), '@nora{Enter}hello')
    await userEvent.dblClick(sendButton())
    expect(fetched).toHaveBeenCalledTimes(1)
    await act(async () => finish(new Response(null, { status: 202 })))
  })
  it('keeps the text while a profile is open', async () => {
    show(question)
    await userEvent.type(box(), 'half')
    await userEvent.click(screen.getAllByRole('button', { name: 'Open profile of Nora L News' })[0]!)
    await userEvent.click(within(screen.getByRole('complementary', { name: 'Profile of Nora L News' })).getByRole('button', { name: 'Close' }))
    expect(box().value).toBe('half')
  })
})

describe('writing to everyone', () => {
  const everyone = [{ personId: 'admin-liaison', session: 'ever-admin-liaison' }, { personId: 'news-liaison', session: 'ever-news-liaison' }, { personId: 'news-worker', session: 'Fix rain' }]
  const now = states.map((s) => (s.personId === 'news-worker' ? { ...s, consoles: [{ name: 'Build widgets', status: 'idle' as const, attachId: null }, { name: 'Fix rain', status: 'working' as const, attachId: null }] } : s))
  it('happens without a tag: only those affected reply', async () => {
    render(tower([], now))
    await userEvent.type(box(), 'The API moves.')
    expect(panel().getByText('To everyone running (3). Only agents affected by it reply.')).toBeTruthy()
    expect(panel().getByText('Not running: Alex W Admin')).toBeTruthy()
    await userEvent.keyboard('{Enter}')
    expect(body()).toMatchObject({ text: 'The API moves.', audience: 'affected', to: everyone })
  })
  it('with @all asks everyone for a reply', async () => {
    render(tower([], now))
    await userEvent.type(box(), '@all what are you doing?')
    expect(panel().getByText('To everyone running (3). Everyone has to reply.')).toBeTruthy()
    await userEvent.keyboard('{Enter}')
    expect(body()).toMatchObject({ text: '@all what are you doing?', audience: 'all', to: everyone })
  })
  it('never happens because of a mistyped name', async () => {
    show()
    await userEvent.type(box(), '@n')
    expect(panel().queryByText(/nobody here|To everyone/)).toBeNull()
    await userEvent.type(box(), 'roa stop{Enter}')
    expect(fetched).not.toHaveBeenCalled()
    expect(panel().getByText('“@nroa” is nobody here. Choose a name, or type @all.')).toBeTruthy()
    expect(sendButton().disabled).toBe(true)
  })
  it('says when nobody is running', async () => {
    render(tower([], states.map((s) => ({ ...s, sessions: [] }))))
    await userEvent.type(box(), 'hello{Enter}')
    expect(fetched).not.toHaveBeenCalled()
    expect(panel().getByText('No agent is running.')).toBeTruthy()
  })
  it('is one message, which says who has read it and whose reply is missing', async () => {
    const copy = (to: string, o = {}) => ({ ...reply(to, '@all Hello', { audience: 'all', state: 'read', ...o }), id: `a:${to}`, at: new Date().toISOString() })
    show(copy('admin-liaison', { replied: true }), copy('news-liaison', { replied: false }), copy('news-worker', { state: 'failed', reason: 'It is closed.' }))
    expect(screen.getAllByRole('article')).toHaveLength(1)
    const note = panel().getByRole('log').textContent
    expect(note).toContain('You to everyone')
    expect(note).toContain('Read by 2 of 3')
    expect(note).toContain('No reply yet: Nora L News')
    expect(note).toContain('Not sent to Sam W News. It is closed.')
    await click('Write again')
    expect(box().value).toBe('@Sam W News Hello')
  })
})

describe('state of a sent message', () => {
  const text = () => panel().getByRole('log').querySelector('.note')!.textContent
  const now = () => ({ at: new Date().toISOString() })
  it.each([
    ['sending', null, 'Sending…'], ['sent', null, 'Sent, not read yet'], ['read', null, 'Read'],
    ['failed', 'This agent is not running.', 'Not sent. This agent is not running.'],
    ['unknown', 'EverTower was stopped.', 'Maybe not sent. EverTower was stopped.'],
    ['read', 'The helper changed something.', 'Read. The helper changed something.'],
  ] as const)('%s with reason %s', (state, reason, words) => {
    show({ ...reply('news-liaison', 'Yes', { state, reason }), ...now() })
    expect(text()).toContain('You to Nora L News')
    expect(text()).toContain(words)
  })
  it('explains a message that is not read after a minute', () => {
    vi.useFakeTimers()
    show({ ...reply('news-liaison', 'Yes'), ...now() })
    expect(text()).not.toContain('terminal')
    act(() => { vi.advanceTimersByTime(61_000) })
    expect(text()).toContain('Not read yet. The agent may be busy, or waiting for your OK in its terminal.')
  })
  it('gives a failed message back for another try', async () => {
    show({ ...reply('news-liaison', '@Nora L News hello', { state: 'failed', reason: 'x' }), ...now() })
    await click('Write again')
    expect(box().value).toBe('@Nora L News hello')
    expect(sendButton().disabled).toBe(false)
  })
})
