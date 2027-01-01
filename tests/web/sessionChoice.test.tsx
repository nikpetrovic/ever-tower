// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Console, Item, PersonState } from '../../src/shared/types.ts'
import { Tower } from '../../src/web/App.tsx'
import { closing, towerState } from '../items.ts'

const old: Console = { name: 'Old work', status: 'standby', attachId: 'ab12', sessionId: 's-old' }
const fresh: Console = { name: 'ever-news-0b', status: 'idle', attachId: null, sessionId: 's-new' }
const chat = { id: 'c1', name: 'Sam W News', members: ['news-worker'], updates: 'none' as const }
const states = (...consoles: Console[]): PersonState[] => [{ personId: 'news-worker', status: 'idle', sessions: consoles.map((c) => c.name), consoles }]
const tower = (consoles: Console[], items: Item[] = []) => <Tower state={towerState({ items, states: states(...consoles), conversations: [...towerState().conversations, chat] })} connected reload={async () => {}} />
const fetched = vi.fn<typeof fetch>()
const sentTo = (n = 0) => JSON.parse(String(fetched.mock.calls[n]![1]!.body)).to.map((t: { session: string }) => t.session)
const choice = () => screen.queryByRole('combobox', { name: 'Session of Sam W News' })
const box = () => screen.getByRole<HTMLTextAreaElement>('combobox', { name: 'Message' })
const choose = async (name: RegExp) => {
  await userEvent.click(choice()!)
  await userEvent.click(screen.getByRole('option', { name }))
}
const openChat = () => localStorage.setItem('conversation', 'c1')

beforeEach(() => { localStorage.clear(); localStorage.setItem('suggestions', 'off'); fetched.mockReset().mockImplementation(async () => new Response(null, { status: 202 })); vi.stubGlobal('fetch', fetched) })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('someone with two open sessions', () => {
  it('says what the choice is for, where each session runs, and who gets it until then', async () => {
    openChat()
    render(tower([old, fresh]))
    expect(screen.getByText(/^Sam W News has 2 open sessions\. Which one should get your messages\?/).textContent).toContain('Until you choose, it’s “Old work”.')
    await userEvent.click(choice()!)
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([expect.stringMatching(/Old work.*in the background/), expect.stringMatching(/ever-news-0b.*in a terminal/)])
  })
  it('disappears once chosen, also after sending and a reload', async () => {
    openChat()
    const { unmount } = render(tower([old, fresh]))
    await choose(/ever-news-0b/)
    expect(choice()).toBeNull()
    await userEvent.type(box(), 'Hello{Enter}')
    expect(sentTo()).toEqual(['ever-news-0b'])
    expect(choice()).toBeNull()
    unmount()
    // The session has got another name in the meantime.
    render(tower([old, { ...fresh, name: 'Weather' }]))
    expect(choice()).toBeNull()
    await userEvent.type(box(), 'Again{Enter}')
    expect(sentTo(1)).toEqual(['Weather'])
  })
  it('counts for tagged messages too', async () => {
    localStorage.setItem('sessions', JSON.stringify({ 'news-worker': { id: 's-new', name: 'ever-news-0b' } }))
    render(tower([old, fresh]))
    await userEvent.type(box(), '@sam{Enter}hello{Enter}')
    expect(sentTo()).toEqual(['ever-news-0b'])
  })
  it('comes back when the chosen session is closed and others are open', async () => {
    openChat()
    const { rerender } = render(tower([old, fresh]))
    await choose(/ever-news-0b/)
    await userEvent.type(box(), 'a{Enter}')
    rerender(tower([old, { ...old, name: 'Third', sessionId: 's-3' }]))
    expect(screen.getByText(/^“ever-news-0b” is closed\. Which session should get your messages now\?/)).toBeTruthy()
    await choose(/Third/)
    expect(choice()).toBeNull()
  })
  it('says where messages go when only one session is left, until it is confirmed', async () => {
    openChat()
    const { rerender } = render(tower([old, fresh]))
    await choose(/ever-news-0b/)
    await userEvent.type(box(), 'a{Enter}')
    rerender(tower([old]))
    expect(screen.getByText(/^“ever-news-0b” is closed\. Your messages now go to “Old work”, in the background\./)).toBeTruthy()
    expect(choice()).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'OK' }))
    expect(screen.queryByText(/is closed/)).toBeNull()
    await userEvent.type(box(), 'b{Enter}')
    expect(sentTo(1)).toEqual(['Old work'])
  })
  it('says so when an answer goes to another session than the chosen one', async () => {
    localStorage.setItem('sessions', JSON.stringify({ 'news-worker': { id: 's-new', name: 'ever-news-0b' } }))
    render(tower([old, fresh], [closing('news-worker', 'Which colour?', { forYou: 'open', sessionId: 's-old' })]))
    await userEvent.click(screen.getAllByRole('button', { name: 'Answer' })[0]!)
    expect(screen.getByText(/^This goes to the session that asked\./)).toBeTruthy()
    expect(choice()!.textContent).toContain('Old work')
  })
  it('can be changed in the profile', async () => {
    openChat()
    localStorage.setItem('sessions', JSON.stringify({ 'news-worker': { id: 's-new', name: 'ever-news-0b' } }))
    render(tower([old, fresh]))
    await userEvent.click(screen.getByRole('button', { name: /^Sam W News.*worker/ }))
    const profile = within(screen.getByRole('complementary', { name: 'Profile of Sam W News' }))
    expect(profile.getByText('ever-news-0b').closest('li')!.textContent).toContain('Your messages go here')
    await userEvent.click(profile.getByRole('button', { name: 'Send my messages here' }))
    expect(profile.getByText('Old work').closest('li')!.textContent).toContain('Your messages go here')
  })
})
