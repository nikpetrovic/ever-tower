// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Conversation, Item, NewRole, Person, TowerState } from '../../src/shared/types.ts'
import { Tower } from '../../src/web/App.tsx'
import { testConfig } from '../config.ts'
import { towerState } from '../items.ts'

const clara: Person = { id: 'c', repo: 'ever-news', role: 'researcher', added: true, candidate: true, name: 'Clara R News', photo: '/faces/clara.jpg' }
const chat: Conversation = { id: 'chat-c', name: 'Clara R News', members: ['c'], updates: 'none' }
const said = (text: string): Item => ({ id: `i-${text.length}`, kind: 'closing', via: 'closing', at: '2026-12-26T10:00:00.000Z', dateOnly: false, from: { type: 'person', personId: 'c' }, to: { type: 'you' }, sessionId: 's', text, summary: null, delivery: null, edited: false, forYou: 'open', outgoing: null, chat: 'chat-c' })
const roles: NewRole[] = [
  { name: 'worker', description: '', obstacle: null, tools: null },
  { name: 'researcher', description: '', obstacle: null, tools: ['Read', 'WebSearch'] },
  { name: 'writer', description: '', obstacle: { reason: 'The role “writer” has no instructions yet.', ways: [] }, tools: null },
]
const fetched = vi.fn<(url: string, request?: RequestInit) => Promise<Response>>()
const base = towerState({})
const withClara = (o: Partial<TowerState> = {}) => towerState({ people: [...testConfig.people, clara], conversations: [...base.conversations, chat], states: [{ personId: 'c', status: 'idle', sessions: ['Clara R News'], consoles: [{ name: 'Clara R News', status: 'idle', attachId: 'ab', sessionId: 's' }] }], ...o })
const show = (state: TowerState) => render(<Tower state={state} connected reload={async () => {}} />)
const bodies = (method: string) => fetched.mock.calls.filter(([, r]) => r?.method === method).map(([url, r]) => [url, r!.body ? JSON.parse(String(r!.body)) : null])
const openChat = async () => userEvent.click(within(screen.getByRole('region', { name: 'Candidates' })).getByRole('button', { name: /Clara R News/ }))

beforeEach(() => {
  localStorage.clear(); localStorage.setItem('suggestions', 'off')
  fetched.mockReset().mockImplementation(async (url, r) => (url.startsWith('/api/candidates/roles') ? Response.json(roles) : url === '/api/candidates' ? Response.json(clara, { status: 201 }) : url.endsWith('/employ') ? Response.json({}) : new Response(null, { status: r?.method === 'POST' ? 202 : 204 })))
  vi.stubGlobal('fetch', fetched)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('meeting someone', () => {
  const open = async () => { show(towerState({})); await userEvent.click(screen.getByRole('button', { name: '+ New candidate' })); return within(screen.getByRole('dialog', { name: 'New candidate' })) }
  it('asks for project, role, photo and name, and starts them', async () => {
    const dialog = await open()
    await userEvent.selectOptions(dialog.getByLabelText('Project'), 'ever-news')
    await waitFor(() => expect(dialog.getByLabelText<HTMLSelectElement>('Role').value).toBe('researcher'))
    await userEvent.click(dialog.getByRole('radio', { name: 'Clara' }))
    expect(dialog.getByLabelText<HTMLInputElement>('Name').value).toBe('Clara R News')
    await userEvent.click(dialog.getByRole('button', { name: 'Start the conversation' }))
    expect(bodies('POST')).toEqual([['/api/candidates', { id: expect.any(String), project: 'ever-news', role: 'researcher', name: 'Clara R News', photo: '/faces/clara.jpg' }]])
  })
  it('explains why a role isn’t possible', async () => {
    const dialog = await open()
    await waitFor(() => dialog.getByRole('option', { name: /writer/ }))
    await userEvent.selectOptions(dialog.getByLabelText('Role'), 'writer')
    expect(dialog.getByText(/no instructions yet/)).toBeTruthy()
    expect(dialog.getByRole<HTMLButtonElement>('button', { name: 'Start the conversation' }).disabled).toBe(true)
  })
  it('keeps what was entered when starting fails, and tries again as the same start', async () => {
    const dialog = await open()
    await waitFor(() => expect(dialog.getByLabelText<HTMLSelectElement>('Role').value).toBe('researcher'))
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
    expect(within(screen.getByRole('region', { name: 'People' })).queryByText('Clara R News')).toBeNull()
    expect(within(screen.getByRole('region', { name: 'Your conversations' })).queryByText('Clara R News')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: '+ New conversation' }))
    expect(within(screen.getByRole('dialog')).queryByRole('button', { name: /Clara/ })).toBeNull()
  })
  it('counts as new in the menu, not in the panel', () => {
    show(withClara({ items: [said('What is the goal?')] }))
    expect(screen.getByRole('button', { name: 'To you (0)' })).toBeTruthy()
  })
  it('gets messages, and can be asked to write down what was agreed', async () => {
    show(withClara())
    await openChat()
    await userEvent.type(screen.getByRole('combobox'), 'I need weather data.')
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    await userEvent.click(screen.getByRole('button', { name: 'Write down what we agreed' }))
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
  it('keeps a changed assignment while the user looks at something else', async () => {
    show(withClara({ items: [said('Topic: Weather API\nAssignment: Find one.')] }))
    await openChat()
    await userEvent.click(screen.getByRole('button', { name: 'Employ…' }))
    await userEvent.type(screen.getByLabelText('Assignment'), ' Free.')
    await userEvent.click(screen.getByRole('button', { name: 'Keep talking' }))
    await userEvent.click(screen.getByRole('button', { name: 'Everything' }))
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
    await userEvent.click(within(screen.getByRole('region', { name: 'People' })).getByRole('button', { name: /Marina/ }))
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
    await userEvent.click(within(screen.getByRole('region', { name: 'People' })).getByRole('button', { name: /Marina/ }))
    expect(screen.queryByRole('button', { name: 'Meet a successor' })).toBeNull()
  })
})
