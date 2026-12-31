// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Item, PersonState, TowerState } from '../../src/shared/types.ts'
import { Tower } from '../../src/web/App.tsx'
import { closing, reply, towerState } from '../items.ts'

const console_ = (name: string, sessionId: string) => ({ name, status: 'idle' as const, attachId: null, sessionId })
const states: PersonState[] = [
  { personId: 'admin-worker', status: 'offline', sessions: [] },
  { personId: 'admin-liaison', status: 'idle', sessions: ['admin'], consoles: [console_('admin', 'as')] },
  { personId: 'news-liaison', status: 'idle', sessions: ['news'], consoles: [console_('news', 'ns')] },
  { personId: 'news-worker', status: 'idle', sessions: [], consoles: [] },
]
const nora = (text: string, o: Partial<Item> = {}) => ({ ...closing('news-liaison', text), sessionId: 'ns', forYou: 'open' as const, at: '2026-01-02T10:00:00.000Z', ...o } as Item)
const robin = (text: string, o: Partial<Item> = {}) => ({ ...closing('admin-liaison', text), sessionId: 'as', forYou: 'open' as const, at: '2026-01-02T11:00:00.000Z', ...o } as Item)
const chat = (members: string[]) => ({ conversations: [...towerState().conversations, { id: 'c1', name: 'Mine', members, updates: 'none' as const }] })
const tower = (items: Item[], more: Partial<TowerState> = {}) => <Tower state={towerState({ items, states, ...more })} connected reload={async () => {}} />
const box = () => screen.getByRole<HTMLTextAreaElement>('combobox', { name: 'Message' })
const hint = () => screen.queryByRole('group', { name: 'Suggested reply' })
const fetched = vi.fn<typeof fetch>()
const asked = () => fetched.mock.calls.map(([url]) => String(url)).filter((u) => u.endsWith('/suggestion'))
const sent = () => fetched.mock.calls.filter(([url]) => url === '/api/messages').map(([, init]) => JSON.parse(String(init!.body)))
let answer: string | null

beforeEach(() => {
  localStorage.clear()
  answer = 'Use blue.'
  fetched.mockReset().mockImplementation(async (url) => (String(url).endsWith('/suggestion') ? Response.json({ text: answer }) : new Response(null, { status: 202 })))
  vi.stubGlobal('fetch', fetched)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('a suggested reply', () => {
  it('is shown in grey with its receiver, and Tab puts both into the text box', async () => {
    render(tower([nora('Which colour?')]))
    await waitFor(() => expect(box().placeholder).toBe('Use blue.'))
    expect(hint()!.textContent).toContain('@Nora L News')
    expect(box().value).toBe('')
    await userEvent.click(box())
    await userEvent.tab()
    expect(box().value).toBe('> Which colour?\n\n@Nora L News Use blue.')
    expect(document.activeElement).toBe(box())
    expect(hint()).toBeNull()
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(sent()).toHaveLength(1))
    expect(sent()[0]).toMatchObject({ to: [{ personId: 'news-liaison', session: 'news' }], answers: expect.any(String) })
  })
  it('is never sent while it is only grey', async () => {
    render(tower([nora('Which colour?')]))
    await waitFor(() => expect(hint()).toBeTruthy())
    await userEvent.type(box(), '{Enter}')
    expect(sent()).toEqual([])
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Send' }).disabled).toBe(true)
  })
  it('makes room for what the user types, and goes away with Escape', async () => {
    render(tower([nora('Which colour?')]))
    await waitFor(() => expect(hint()).toBeTruthy())
    await userEvent.type(box(), 'No')
    expect(hint()).toBeNull()
    expect(box().value).toBe('No')
    await userEvent.clear(box())
    expect(hint()).toBeTruthy()
    await userEvent.keyboard('{Escape}')
    expect(hint()).toBeNull()
    // Tab moves on as usual then.
    await userEvent.tab()
    expect(document.activeElement).not.toBe(box())
    expect(box().value).toBe('')
  })
  it('lets Shift+Tab leave the text box, and Tab still choose a name', async () => {
    render(tower([nora('Which colour?')]))
    await waitFor(() => expect(hint()).toBeTruthy())
    await userEvent.click(box())
    await userEvent.tab({ shift: true })
    expect(box().value).toBe('')
    expect(document.activeElement).not.toBe(box())
    await userEvent.type(box(), '@rob')
    await userEvent.tab()
    expect(box().value).toBe('@Robin L Admin ')
  })
  it('can be used with the mouse', async () => {
    render(tower([nora('Which colour?')]))
    await waitFor(() => expect(hint()).toBeTruthy())
    await userEvent.click(within(hint()!).getByRole('button', { name: 'Use' }))
    expect(box().value).toContain('Use blue.')
    expect(document.activeElement).toBe(box())
  })
  it('is for the newest open question, or the one that is being answered', async () => {
    const first = nora('Which colour?')
    render(tower([first, robin('Which size?')]))
    await waitFor(() => expect(hint()!.textContent).toContain('@Robin L Admin'))
    await userEvent.click(within(screen.getByRole('complementary', { name: 'To you' })).getAllByRole('button', { name: 'Answer' })[0]!)
    await waitFor(() => expect(hint()!.textContent).toContain('@Nora L News'))
    // The box has the quoted question, so the suggestion is next to it.
    expect(hint()!.textContent).toContain('Use blue.')
    await userEvent.keyboard('{Tab}')
    expect(box().value).toBe('> Which colour?\n\n@Nora L News Use blue.')
  })
  it('skips questions that are answered, or that need the console', async () => {
    const [one, two] = [nora('Which colour?'), robin('Shall I merge it?')]
    render(tower([one, two, reply('news-liaison', 'Blue', { answers: one.id })]))
    await new Promise((done) => setTimeout(done, 30))
    expect(asked()).toEqual([])
    expect(hint()).toBeNull()
  })
  it('in a conversation has no tag, and goes only to the one who asks', async () => {
    localStorage.setItem('conversation', 'c1')
    render(tower([nora('Which colour?', { chat: 'c1' }), robin('Which size?')], chat(['admin-liaison', 'news-liaison'])))
    await waitFor(() => expect(hint()!.textContent).toContain('@Nora L News'))
    await userEvent.click(box())
    await userEvent.tab()
    expect(box().value).toBe('> Which colour?\n\nUse blue.')
    expect(screen.getByText(/Only to Nora L News/)).toBeTruthy()
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(sent()).toHaveLength(1))
    expect(sent()[0].to).toHaveLength(1)
  })
  it('forgets who asked when another question is answered, or when the text is deleted', async () => {
    localStorage.setItem('conversation', 'c1')
    render(tower([nora('Which colour?', { chat: 'c1' }), robin('Which size?', { chat: 'c1' })], chat(['admin-liaison', 'news-liaison'])))
    await waitFor(() => expect(hint()!.textContent).toContain('@Robin L Admin'))
    await userEvent.click(box())
    await userEvent.tab()
    expect(screen.getByText(/Only to Robin L Admin/)).toBeTruthy()
    await userEvent.click(screen.getAllByRole('button', { name: 'Answer' })[0]!)
    expect(screen.queryByText(/Only to/)).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await userEvent.click(box())
    await userEvent.tab()
    expect(screen.getByText(/Only to Robin L Admin/)).toBeTruthy()
    await userEvent.clear(box())
    expect(screen.queryByText(/Only to/)).toBeNull()
  })
  it('shows nothing when there is none, and doesn’t show a late one for an answered question', async () => {
    answer = null
    const view = render(tower([nora('Which colour?')]))
    await waitFor(() => expect(asked()).toHaveLength(1))
    expect(hint()).toBeNull()
    view.unmount()
    let finish = (_: Response) => {}
    fetched.mockImplementation(() => new Promise((done) => { finish = done }))
    const question = nora('Which size?')
    const next = render(tower([question]))
    next.rerender(tower([{ ...question, forYou: 'done' }]))
    finish(Response.json({ text: 'Large.' }))
    await new Promise((done) => setTimeout(done, 20))
    expect(hint()).toBeNull()
  })
  it('asks once per question, and not at all when it is switched off', async () => {
    const question = nora('Which colour?')
    const view = render(tower([question]))
    await waitFor(() => expect(hint()).toBeTruthy())
    view.rerender(tower([{ ...question }]))
    expect(asked()).toEqual([`/api/items/${question.id}/suggestion`])
    await userEvent.click(screen.getByRole('button', { name: /^Settings/ }))
    await userEvent.click(screen.getByRole('switch', { name: 'Suggested replies', checked: true }))
    expect(screen.getByRole('switch', { name: 'Suggested replies' }).getAttribute('aria-checked')).toBe('false')
    await userEvent.click(screen.getByRole('button', { name: 'Everything' }))
    expect(hint()).toBeNull()
    view.rerender(tower([question, robin('Which size?')]))
    await new Promise((done) => setTimeout(done, 20))
    expect(asked()).toHaveLength(1)
  })
})
