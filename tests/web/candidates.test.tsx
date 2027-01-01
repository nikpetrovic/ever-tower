// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Conversation, Item, NewRole, Person, TowerState } from '../../src/shared/types.ts'
import { ASK_FOR_AGREEMENT } from '../../src/shared/agreement.ts'
import { Tower } from '../../src/web/App.tsx'
import { testConfig } from '../config.ts'
import { towerState } from '../items.ts'
import { pick } from './pick.ts'

const clara: Person = { id: 'c', repo: 'ever-news', role: 'researcher', added: true, candidate: true, name: 'Clara R News', photo: '/faces/clara.jpg' }
const chat: Conversation = { id: 'chat-c', name: 'Clara R News', members: ['c'], updates: 'none' }
const said = (text: string): Item => ({ id: `i-${text.length}`, kind: 'closing', via: 'closing', at: '2026-12-26T10:00:00.000Z', dateOnly: false, from: { type: 'person', personId: 'c' }, to: { type: 'you' }, sessionId: 's', text, summary: null, delivery: null, edited: false, forYou: 'open', outgoing: null, chat: 'chat-c' })
const at = (m: number) => `2026-12-26T1${m}:00:00.000Z`
const yours = (text: string, m: number): Item => ({ ...said(text), id: `y-${m}`, kind: 'within', via: 'reply', at: at(m), from: { type: 'you' }, to: { type: 'person', personId: 'c' }, forYou: null, outgoing: { state: 'sent', reason: null, urgent: false, answers: null } })
const roles: NewRole[] = [
  { name: 'worker', description: '', obstacle: null, tools: null },
  { name: 'researcher', description: '', obstacle: null, tools: ['Read', 'WebSearch'] },
  { name: 'writer', description: '', obstacle: { reason: 'The role “writer” has no instructions yet.', ways: [] }, tools: null },
]
const fetched = vi.fn<(url: string, request?: RequestInit) => Promise<Response>>()
const base = towerState({})
const withClara = (o: Partial<TowerState> = {}) => towerState({ people: [...testConfig.people, clara], conversations: [...base.conversations, chat], states: [{ personId: 'c', status: 'idle', sessions: ['Clara R News'], consoles: [{ name: 'Clara R News', status: 'idle', attachId: 'ab', sessionId: 's' }] }], ...o })
const page = (state: TowerState) => <Tower state={state} connected reload={async () => {}} />
const show = (state: TowerState) => render(page(state))
const bodies = (method: string) => fetched.mock.calls.filter(([, r]) => r?.method === method).map(([url, r]) => [url, r!.body ? JSON.parse(String(r!.body)) : null])
const openChat = async () => userEvent.click(within(screen.getByRole('region', { name: 'Candidates' })).getByRole('button', { name: /^Clara R News/ }))

beforeEach(() => {
  localStorage.clear(); localStorage.setItem('suggestions', 'off')
  fetched.mockReset().mockImplementation(async (url, r) => (url.startsWith('/api/candidates/roles') ? Response.json(roles) : url === '/api/candidates' ? Response.json(clara, { status: 201 }) : url.endsWith('/employ') ? Response.json({}) : new Response(null, { status: r?.method === 'POST' ? 202 : 204 })))
  vi.stubGlobal('fetch', fetched)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('with colleagues', () => {
  const meeting = { ...chat, members: ['c', 'news-worker'] }
  it('are chosen in the window, and nobody is chosen at first', async () => {
    show(towerState({}))
    await userEvent.click(screen.getByRole('button', { name: '+ New candidate' }))
    const dialog = within(screen.getByRole('dialog', { name: 'New candidate' }))
    const all = within(dialog.getByRole('group', { name: 'Who introduces the work?' })).getAllByRole<HTMLInputElement>('checkbox')
    expect(all).toHaveLength(testConfig.people.length)
    expect(all.some((c) => c.checked)).toBe(false)
    await userEvent.click(dialog.getByRole('checkbox', { name: /^Sam W News/ }))
    await waitFor(() => expect(dialog.getByLabelText('Role').textContent).toBe('researcher'))
    await userEvent.click(dialog.getByRole('button', { name: 'Start the conversation' }))
    expect(bodies('POST')[0]![1]).toMatchObject({ guests: ['news-worker'] })
  })
  it('can be invited later', async () => {
    show(withClara({ conversations: [...base.conversations, meeting] }))
    await openChat()
    await userEvent.click(screen.getByRole('button', { name: 'Colleagues here (1)…' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Colleagues in this conversation' }))
    expect(dialog.getByRole<HTMLInputElement>('checkbox', { name: /^Sam W News/ }).checked).toBe(true)
    await userEvent.click(dialog.getByRole('checkbox', { name: /^Nora L News/ }))
    await userEvent.click(dialog.getByRole('button', { name: 'Save' }))
    expect(bodies('PUT')).toEqual([['/api/candidates/c/guests', { people: ['news-worker', 'news-liaison'] }]])
  })
  it('don’t count as the candidate when the assignment is written', async () => {
    const sams = { ...said('Topic: Wrong\nAssignment: Not from Clara'), id: 'sam', chat: 'chat-c', at: at(3), from: { type: 'person', personId: 'news-worker' } } as Item
    show(withClara({ conversations: [...base.conversations, meeting], items: [{ ...said('Topic: Right\nAssignment: From Clara'), chat: 'chat-c' }, sams] }))
    await openChat()
    await userEvent.click(screen.getByRole('button', { name: 'Employ…' }))
    expect(screen.getByLabelText<HTMLInputElement>('Topic').value).toBe('Right')
  })
})

describe('meeting someone', () => {
  const open = async () => { show(towerState({})); await userEvent.click(screen.getByRole('button', { name: '+ New candidate' })); return within(screen.getByRole('dialog', { name: 'New candidate' })) }
  it('asks for project, role, photo and name, and starts them', async () => {
    const dialog = await open()
    await pick(dialog.getByLabelText('Project'), 'ever-news')
    await waitFor(() => expect(dialog.getByLabelText('Role').textContent).toBe('researcher'))
    await userEvent.click(dialog.getByRole('radio', { name: 'Clara' }))
    expect(dialog.getByLabelText<HTMLInputElement>('Name').value).toBe('Clara R News')
    await userEvent.click(dialog.getByRole('button', { name: 'Start the conversation' }))
    expect(bodies('POST')).toEqual([['/api/candidates', { id: expect.any(String), project: 'ever-news', role: 'researcher', name: 'Clara R News', photo: '/faces/clara.jpg' }]])
  })
  it('explains why a role isn’t possible', async () => {
    const dialog = await open()
    await waitFor(() => expect(dialog.getByLabelText('Role').textContent).not.toBe('Choose'))
    await pick(dialog.getByLabelText('Role'), 'writer')
    expect(dialog.getByText(/no instructions yet/)).toBeTruthy()
    expect(dialog.getByRole<HTMLButtonElement>('button', { name: 'Start the conversation' }).disabled).toBe(true)
  })
  it('keeps what was entered when starting fails, and tries again as the same start', async () => {
    const dialog = await open()
    await waitFor(() => expect(dialog.getByLabelText('Role').textContent).toBe('researcher'))
    const usual = fetched.getMockImplementation()!
    fetched.mockImplementation(async (url, r) => (url === '/api/candidates' ? Response.json({ message: 'Not trusted', obstacle: { reason: 'Not trusted', ways: [{ title: 'Once', steps: [{ text: 'Run', command: 'cd x && claude' }] }] } }, { status: 409 }) : usual(url, r)))
    await userEvent.click(dialog.getByRole('button', { name: 'Start the conversation' }))
    expect(await dialog.findByText('cd x && claude')).toBeTruthy()
    await userEvent.click(dialog.getByRole('button', { name: 'Start the conversation' }))
    const [first, second] = bodies('POST').map(([, b]) => (b as { id: string }).id)
    expect(first).toBe(second)
  })
})

describe('a candidate', () => {
  it('is apart from the people, and only in their own conversation', async () => {
    show(withClara())
    expect(within(screen.getByRole('region', { name: 'Agents' })).queryByText('Clara R News')).toBeNull()
    expect(within(screen.getByRole('region', { name: 'Your conversations' })).queryByText('Clara R News')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: '+ New conversation' }))
    expect(within(screen.getByRole('dialog')).queryByRole('button', { name: /Clara/ })).toBeNull()
  })
  it('counts as new in the menu, not in the panel', () => {
    show(withClara({ items: [said('What is the goal?')] }))
    expect(screen.getByRole('button', { name: 'To you (0)' })).toBeTruthy()
  })
  it('gets messages, and writes down what was agreed when the user wants to employ', async () => {
    show(withClara({ items: [yours('I need weather data.', 1), said('Worldwide?')] }))
    await openChat()
    await userEvent.type(screen.getByRole('combobox'), 'I need weather data.')
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    await userEvent.click(screen.getByRole('button', { name: 'Employ…' }))
    expect(screen.getByRole('status').textContent).toContain('Clara R News is writing down what you agreed')
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Employ' }).disabled).toBe(true)
    const sent = bodies('POST').map(([, b]) => b as { to: object[]; text: string; chat: string })
    expect(sent).toHaveLength(2)
    expect(sent[0]).toMatchObject({ to: [{ personId: 'c', session: 'Clara R News' }], text: 'I need weather data.', chat: 'chat-c' })
    expect(sent[1]).toMatchObject({ to: [{ personId: 'c', session: 'Clara R News' }], chat: 'chat-c', text: expect.stringContaining('Topic:') })
  })
  it('is employed with what was agreed, after the user has changed it', async () => {
    show(withClara({ items: [said('Topic: Weather API\nAssignment: Find one.')] }))
    await openChat()
    await userEvent.click(screen.getByRole('button', { name: 'Employ…' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Employ Clara R News' }))
    expect(dialog.getByLabelText<HTMLInputElement>('Topic').value).toBe('Weather API')
    expect(await dialog.findByText(/Read, WebSearch/)).toBeTruthy()
    await userEvent.type(dialog.getByLabelText('Assignment'), ' Free.')
    await userEvent.click(dialog.getByRole('button', { name: 'Keep talking' }))
    await userEvent.click(screen.getByRole('button', { name: 'Employ…' }))
    await userEvent.click(screen.getByRole('button', { name: 'Employ' }))
    expect(bodies('POST')).toEqual([['/api/candidates/c/employ', { id: expect.any(String), assignment: { topic: 'Weather API', text: 'Find one. Free.' } }]])
  })
  it('is briefed by colleagues when it is a coordinator, unless the user doesn’t want that', async () => {
    const henry: Person = { ...clara, role: 'coordinator', repo: 'coordination', covers: ['ever-news'] }
    const usual = fetched.getMockImplementation()!
    fetched.mockImplementation(async (url, r) => (url.startsWith('/api/candidates/roles') ? Response.json([{ name: 'coordinator', description: '', obstacle: null, tools: ['Read'] }]) : usual(url, r)))
    const employIt = async (change?: () => Promise<void>) => {
      show(withClara({ people: [...testConfig.people, henry], items: [said('Topic: News\nAssignment: Plan it.')] }))
      await openChat()
      await userEvent.click(screen.getByRole('button', { name: 'Employ…' }))
      await change?.()
      await userEvent.click(screen.getByRole('button', { name: 'Employ' }))
      cleanup()
    }
    const choice = () => screen.getByRole<HTMLInputElement>('checkbox', { name: 'Nora L News and Sam W News will brief Clara R News' })
    await employIt()
    await employIt(async () => { expect(choice().checked).toBe(true); await userEvent.click(choice()) })
    expect(bodies('POST').map(([, b]) => (b as { briefers?: string[] }).briefers)).toEqual([['news-liaison', 'news-worker'], undefined])
  })
  it('keeps a changed assignment while the user looks at something else', async () => {
    show(withClara({ items: [said('Topic: Weather API\nAssignment: Find one.')] }))
    await openChat()
    await userEvent.click(screen.getByRole('button', { name: 'Employ…' }))
    await userEvent.type(screen.getByLabelText('Assignment'), ' Free.')
    await userEvent.click(screen.getByRole('button', { name: 'Keep talking' }))
    await userEvent.click(screen.getByRole('button', { name: 'Home' }))
    expect(screen.queryByText(/Find one/)).toBeNull()
    await openChat()
    await userEvent.click(screen.getByRole('button', { name: 'Employ…' }))
    expect(screen.getByLabelText<HTMLTextAreaElement>('Assignment').value).toBe('Find one. Free.')
  })
  it('can’t be employed without an assignment', async () => {
    show(withClara())
    await openChat()
    await userEvent.click(screen.getByRole('button', { name: 'Employ…' }))
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Employ' }).disabled).toBe(true)
  })
  it('shows what the candidate wrote, in the open window', async () => {
    const asked = [yours('Weather.', 1), said('Worldwide?'), yours(ASK_FOR_AGREEMENT, 2)]
    const { rerender } = show(withClara({ items: asked }))
    await openChat()
    await userEvent.click(screen.getByRole('button', { name: 'Employ…' }))
    expect(bodies('POST')).toEqual([])
    rerender(page(withClara({ items: [...asked, { ...said('Topic: Weather\nAssignment: Find one.'), at: at(3) }] })))
    expect(screen.getByLabelText<HTMLTextAreaElement>('Assignment').value).toBe('Find one.')
    expect(screen.getByText(/From your conversation/)).toBeTruthy()
  })
  it('asks again only when something was said since', async () => {
    const before = [yours('Weather.', 1), { ...said('Topic: Weather\nAssignment: Find one.'), at: at(2) }]
    show(withClara({ items: [...before, yours('Only free ones.', 3)] }))
    await openChat()
    await userEvent.click(screen.getByRole('button', { name: 'Employ…' }))
    expect(bodies('POST')).toHaveLength(1)
  })
  it('lets the user write it, and keeps that when the candidate answers later', async () => {
    const asked = [yours('Weather.', 1), yours(ASK_FOR_AGREEMENT, 2)]
    const { rerender } = show(withClara({ items: asked }))
    await openChat()
    await userEvent.click(screen.getByRole('button', { name: 'Employ…' }))
    await userEvent.click(screen.getByRole('button', { name: 'Write it myself' }))
    await userEvent.type(screen.getByLabelText('Assignment'), 'Mine')
    rerender(page(withClara({ items: [...asked, { ...said('Topic: Weather\nAssignment: Theirs'), at: at(3) }] })))
    expect(screen.getByLabelText<HTMLTextAreaElement>('Assignment').value).toBe('Mine')
  })
  it('says when the candidate couldn’t be asked, or answered something else', async () => {
    show(withClara({ items: [yours(ASK_FOR_AGREEMENT, 1), { ...said('Which countries?'), at: at(2) }] }))
    await openChat()
    fetched.mockImplementation(async (url) => (url.startsWith('/api/candidates/roles') ? Response.json(roles) : Response.json({ message: 'No connection.' }, { status: 500 })))
    await userEvent.click(screen.getByRole('button', { name: 'Employ…' }))
    expect(await screen.findByText(/couldn’t be asked: No connection./)).toBeTruthy()
    expect(screen.getByLabelText('Assignment')).toBeTruthy()
  })
  it('is only sent away after one question', async () => {
    show(withClara())
    await openChat()
    await userEvent.click(screen.getByRole('button', { name: 'Don’t employ' }))
    expect(bodies('DELETE')).toEqual([])
    await userEvent.click(screen.getByRole('button', { name: 'End the conversation' }))
    expect(bodies('DELETE')).toEqual([['/api/candidates/c', null]])
  })
})

describe('a successor', () => {
  const marina: Person = { id: 'm', repo: 'ever-news', role: 'researcher', added: true, name: 'Marina R News', photo: '/faces/emma.jpg', assignment: { topic: 'Stocks', text: 'Watch them.', at: '2026-12-26T10:00:00.000Z' } }
  it('is met from the profile, with the same role and gender', async () => {
    show(towerState({ people: [...testConfig.people, marina], states: [{ personId: 'm', status: 'offline', sessions: [], canMeetSuccessor: true, lost: { reason: 'Gone.', ways: [] } }] }))
    await userEvent.click(within(screen.getByRole('region', { name: 'Agents' })).getByRole('button', { name: /^Marina/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Meet a successor' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Successor of Marina R News' }))
    expect(dialog.queryByLabelText('Project')).toBeNull()
    expect(dialog.queryByLabelText('Role')).toBeNull()
    expect(dialog.queryByRole('radio', { name: 'Leo' })).toBeNull()
    await waitFor(() => expect(dialog.getByRole<HTMLButtonElement>('button', { name: 'Start the conversation' }).disabled).toBe(false))
    await userEvent.click(dialog.getByRole('button', { name: 'Start the conversation' }))
    expect(bodies('POST')).toEqual([['/api/candidates', { id: expect.any(String), project: 'ever-news', role: 'researcher', name: 'Clara R News', photo: '/faces/clara.jpg', succeeds: 'm' }]])
  })
  it('starts with the assignment of the one before', async () => {
    show(withClara({ people: [...testConfig.people, marina, { ...clara, succeeds: 'm' }] }))
    await openChat()
    expect(screen.getByText(/takes over from Marina R News/)).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Employ…' }))
    expect(screen.getByLabelText<HTMLTextAreaElement>('Assignment').value).toBe('Watch them.')
  })
  it('isn’t offered when the server says that it wouldn’t work', async () => {
    show(towerState({ people: [...testConfig.people, marina], states: [{ personId: 'm', status: 'offline', sessions: [], lost: { reason: 'Gone.', ways: [] } }] }))
    await userEvent.click(within(screen.getByRole('region', { name: 'Agents' })).getByRole('button', { name: /^Marina/ }))
    expect(screen.queryByRole('button', { name: 'Meet a successor' })).toBeNull()
  })
})
