// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Item, PersonState } from '../../src/shared/types.ts'
import { Tower } from '../../src/web/App.tsx'
import { closing, item, reply, towerState } from '../items.ts'

const both = { id: 'c1', name: 'Nora and Sam', members: ['news-liaison', 'news-worker'], updates: 'none' as const }
const states: PersonState[] = [
  { personId: 'admin-worker', status: 'idle', sessions: ['Admin'] },
  { personId: 'admin-liaison', status: 'idle', sessions: ['ever-admin-liaison'] },
  { personId: 'news-liaison', status: 'offline', sessions: [], asleep: { sessionId: 's-nora', name: 'ever-news-liaison', lastUsed: '2026-01-02T09:00:00.000Z' } },
  { personId: 'news-worker', status: 'working', sessions: ['Build widgets'], consoles: [{ name: 'Build widgets', status: 'working', attachId: null, sessionId: 'news-worker-session' }] },
]
const time = (minute: number) => new Date(Date.UTC(2026, 0, 2, 10, minute)).toISOString()
const mine = (text: string, minute: number): Item[] => both.members.map((to) => ({ ...reply(to, text, { state: 'read' }), id: `${text}:${to}`, at: time(minute), chat: 'c1' }))
const tower = (items: Item[], now = states) => <Tower state={towerState({ items, states: now, conversations: [...towerState().conversations, both] })} connected reload={async () => {}} />
const show = (...items: Item[]) => render(tower(items))
const open = (name: string | RegExp = /^Nora and Sam/) => userEvent.click(screen.getByRole('button', { name }))
const main = () => within(screen.getByRole('main'))
const badge = (name: string) => within(screen.getByRole('button', { name: new RegExp(`^${name}`) })).queryByText(/^\d+$/)?.textContent ?? null
const fetched = vi.fn<typeof fetch>()
const sent = () => JSON.parse(String(fetched.mock.calls[0]![1]!.body))

beforeEach(() => { localStorage.clear(); localStorage.setItem('suggestions', 'off'); fetched.mockReset().mockImplementation(async () => new Response(null, { status: 202 })); vi.stubGlobal('fetch', fetched) })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('a conversation you created', () => {
  it('is a chat with only its own messages, each once, and without the panel', async () => {
    show(...mine('How far are you?', 0), closing('news-worker', 'Half done.', { at: time(1), chat: 'c1' }), closing('news-worker', 'Something else.', { at: time(2) }), item({ text: 'Between liaisons' }))
    expect(screen.getByRole('complementary', { name: 'To you' })).toBeTruthy()
    await open()
    expect(main().getAllByText('How far are you?')).toHaveLength(1)
    expect(main().getByText('Half done.')).toBeTruthy()
    for (const text of ['Something else.', 'Between liaisons']) expect(screen.queryByText(text)).toBeNull()
    expect(screen.queryByRole('complementary', { name: 'To you' })).toBeNull()
    for (const name of [/^To you/, 'Lanes', 'Updates']) expect(screen.queryByRole('button', { name })).toBeNull()
  })
  it('sends to all members without a tag, wakes those offline, and says so before', async () => {
    show()
    await open()
    await userEvent.type(main().getByRole('combobox', { name: 'Message' }), 'Hello')
    expect(main().getByText(/Nora L News is offline\. Sending wakes them up/)).toBeTruthy()
    expect(main().queryByRole('checkbox', { name: 'Urgent' })).toBeNull()
    await userEvent.keyboard('{Enter}')
    expect(sent()).toMatchObject({ text: 'Hello', chat: 'c1', audience: null, answers: null,
      to: [{ personId: 'news-liaison', session: 'ever-news-liaison', wake: 's-nora' }, { personId: 'news-worker', session: 'Build widgets' }] })
  })
  it('can be with one agent', async () => {
    const one = { id: 'c2', name: 'Only Sam', members: ['news-worker'], updates: 'none' as const }
    render(<Tower state={towerState({ items: [], states, conversations: [...towerState().conversations, one] })} connected reload={async () => {}} />)
    await open(/^Only Sam/)
    await userEvent.type(main().getByRole('combobox', { name: 'Message' }), 'Hello{Enter}')
    expect(sent()).toMatchObject({ text: 'Hello', chat: 'c2', to: [{ personId: 'news-worker' }] })
  })
  it('keeps what you are writing apart from other conversations', async () => {
    show()
    await userEvent.type(screen.getByRole('combobox', { name: 'Message' }), 'For everyone')
    await open()
    const box = () => screen.getByRole<HTMLTextAreaElement>('combobox', { name: 'Message' })
    expect(box().value).toBe('')
    await userEvent.type(box(), 'For two')
    await open(/^Everything/)
    expect(box().value).toBe('For everyone')
    await open()
    expect(box().value).toBe('For two')
  })
  it('answers a question there with one click, only to the agent who asked', async () => {
    show(closing('news-worker', 'Should I use blue?', { at: time(1), chat: 'c1', forYou: 'open' }))
    await open()
    await userEvent.click(main().getByRole('button', { name: 'Yes' }))
    expect(sent()).toMatchObject({ chat: 'c1', to: [{ personId: 'news-worker' }] })
  })
  it('sends a typed answer to all members', async () => {
    show(closing('news-worker', 'Which colour?', { id: 'q', at: time(1), chat: 'c1', forYou: 'open' }))
    await open()
    await userEvent.click(main().getByRole('button', { name: 'Answer' }))
    await userEvent.keyboard('Blue{Enter}')
    expect(sent()).toMatchObject({ chat: 'c1', answers: 'q', to: [{ personId: 'news-liaison' }, { personId: 'news-worker' }] })
  })
  it('keeps an answer from the panel in the conversation', async () => {
    show(closing('news-worker', 'Which colour?', { at: time(1), chat: 'c1', forYou: 'open' }))
    await userEvent.click(within(screen.getByRole('complementary', { name: 'To you' })).getByRole('button', { name: 'Answer' }))
    await userEvent.keyboard('Blue{Enter}')
    expect(sent()).toMatchObject({ chat: 'c1', to: [{ personId: 'news-worker' }] })
  })
  it('says when someone you tag is not a member, and offers only members', async () => {
    show()
    await open()
    await userEvent.type(main().getByRole('combobox', { name: 'Message' }), '@')
    expect(main().getAllByRole('option').map((o) => o.getAttribute('aria-label'))).toEqual(['Nora L News', 'Sam W News'])
    await userEvent.keyboard('Alex W Admin hi')
    expect(main().getByText('Alex W Admin isn’t in this conversation and won’t get this.')).toBeTruthy()
  })
  it('reaches the others when a member can’t be woken, who gets it later', async () => {
    render(tower([], states.map((s) => (s.personId === 'news-liaison' ? { ...s, asleep: undefined } : s))))
    await open()
    expect(main().getByText('Nora L News is not running and gets this later.')).toBeTruthy()
    await userEvent.type(main().getByRole('combobox', { name: 'Message' }), 'Hello{Enter}')
    expect(sent().to.map((t: { personId: string }) => t.personId)).toEqual(['news-worker'])
    expect(sent().waits).toEqual(['news-liaison'])
  })
  it('keeps a message for someone whose role isn’t active', async () => {
    render(tower([], states.map((s) => (s.personId === 'news-liaison' ? { ...s, roleProblem: { reason: 'Not started with it.', ways: [] } } : s))))
    await open()
    expect(main().getByText('Role not active, so Nora L News gets this later.')).toBeTruthy()
    await userEvent.type(main().getByRole('combobox', { name: 'Message' }), 'Hello{Enter}')
    expect(sent().waits).toEqual(['news-liaison'])
  })
  it('says who gets a message later', async () => {
    const [nora, sam] = mine('How far are you?', 0)
    show({ ...nora!, outgoing: { ...nora!.outgoing!, state: 'waiting' } }, sam!)
    await open()
    expect(main().getByText('Read by 1 of 2.')).toBeTruthy()
    expect(main().getByText('Nora L News can’t be reached and gets this later.')).toBeTruthy()
  })
  it('writes again only to those who did not get it', async () => {
    const [nora, sam] = mine('Hi', 0)
    show(nora!, { ...sam!, outgoing: { ...sam!.outgoing!, state: 'failed', reason: 'No.' } })
    await open()
    await userEvent.click(main().getByRole('button', { name: 'Write again' }))
    expect(main().getByText(/^Only to Sam W News/)).toBeTruthy()
    await userEvent.click(main().getByRole('button', { name: 'Send' }))
    expect(sent().to.map((t: { personId: string }) => t.personId)).toEqual(['news-worker'])
  })
  it('says how to start when it is empty', async () => {
    show()
    await open()
    expect(main().getByText(/Nora L News and Sam W News will get what you write/)).toBeTruthy()
  })
  it('leaves the panel to "Everything"', async () => {
    show()
    await open('Liaisons')
    expect(screen.queryByRole('complementary', { name: 'To you' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Lanes' })).toBeTruthy()
  })
})

describe('the number of new messages', () => {
  const old = closing('news-worker', 'Old.', { at: time(0) })
  const inChat = closing('news-worker', 'In the chat.', { at: time(5), chat: 'c1' })
  const elsewhere = closing('admin-worker', 'Elsewhere.', { at: time(6) })
  it('starts at nothing, and counts what arrives where you are not looking', async () => {
    const view = show(old)
    await open('Liaisons')
    expect(badge('Everything')).toBeNull()
    view.rerender(tower([old, inChat, elsewhere]))
    expect([badge('Everything'), badge('Nora and Sam')]).toEqual(['2', '1'])
    await open()
    expect([badge('Everything'), badge('Nora and Sam')]).toEqual(['1', null])
    await open(/^Everything/)
    expect(badge('Everything')).toBeNull()
  })
  it('is cleared for the chat too when you read it under "Everything", also after a reload', async () => {
    const view = show(old)
    view.rerender(tower([old, inChat, elsewhere]))
    expect([badge('Everything'), badge('Nora and Sam')]).toEqual([null, null])
    view.unmount()
    show(old, inChat, elsewhere)
    expect(badge('Everything')).toBeNull()
  })
  it('never counts your own messages', async () => {
    const view = show(old)
    await open('Liaisons')
    view.rerender(tower([old, ...mine('Hi', 3)]))
    expect([badge('Everything'), badge('Nora and Sam')]).toEqual([null, null])
  })
  it('is cleared here when you read the message in another tab, and keeps what both have read', async () => {
    const view = show(old)
    await open('Liaisons')
    view.rerender(tower([old, inChat, elsewhere]))
    expect(badge('Everything')).toBe('2')
    const mine = JSON.parse(localStorage.getItem('read')!)
    const theirs = JSON.stringify({ ...mine, ids: { ...mine.ids, [inChat.id]: inChat.at } })
    localStorage.setItem('read', theirs)
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key: 'read', newValue: theirs })) })
    expect([badge('Everything'), badge('Nora and Sam')]).toEqual(['1', null])
    // Read elsewhere, but this tab hasn't heard of it yet: writing must not undo it.
    const more = closing('news-worker', 'More.', { at: time(7) })
    localStorage.setItem('read', JSON.stringify({ ...mine, ids: { ...mine.ids, [inChat.id]: inChat.at, [more.id]: more.at } }))
    await open(/^Everything/)
    expect(Object.keys(JSON.parse(localStorage.getItem('read')!).ids)).toEqual(expect.arrayContaining([inChat.id, elsewhere.id, more.id]))
  })
  it('is cleared when the conversation is shown in a window', async () => {
    const view = show(old)
    await userEvent.click(screen.getByRole('button', { name: /^To you/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Windows' }))
    view.rerender(tower([old, inChat, elsewhere]))
    await userEvent.click(screen.getByRole('button', { name: 'List' }))
    expect([badge('Everything'), badge('Nora and Sam')]).toEqual(['1', null])
  })
  it('stays when the window leaves the message out', async () => {
    const view = show(old)
    await userEvent.click(screen.getByRole('button', { name: /^To you/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Closing replies' }))
    await userEvent.click(screen.getByRole('button', { name: 'Windows' }))
    view.rerender(tower([old, inChat]))
    await userEvent.click(screen.getByRole('button', { name: 'List' }))
    expect(badge('Nora and Sam')).toBe('1')
  })
})
