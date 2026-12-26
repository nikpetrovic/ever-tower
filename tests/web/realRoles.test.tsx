// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Obstacle, PersonState, RunningAgent, SessionChoices, TowerState } from '../../src/shared/types.ts'
import { Tower } from '../../src/web/App.tsx'
import { testConfig } from '../config.ts'
import { choicesFor, towerState } from '../items.ts'

const session: RunningAgent = { sessionId: 's1', name: 'Weather', project: 'ever-news', path: '/x/ever-news', status: 'idle' }
const RESTART = "cd '/x/ever-news' && claude --resume s1 --agent researcher"
const needsRestart: Obstacle = { reason: 'This session can’t become a researcher while it is running.', ways: [{ title: 'Restart it', steps: [{ text: 'Type /exit in its console.' }, { text: 'Run this.', command: RESTART }] }] }
const marina = { id: 'm', repo: 'ever-news', role: 'researcher', name: 'Marina R News', photo: '/faces/emma.jpg', added: true as const, tool: 'pi' as const }
const off: PersonState = { personId: 'm', status: 'idle', sessions: ['Weather'], consoles: [{ name: 'Weather', status: 'idle', attachId: null, sessionId: 's1' }], roleProblem: { reason: 'The role isn’t applied yet.', ways: [] }, restart: "cd '/x' && pi --session s1" }
const working: PersonState = { personId: 'news-worker', status: 'idle', sessions: ['News'], consoles: [{ name: 'News', status: 'idle', attachId: null, sessionId: 'nw' }] }
const others = testConfig.people.filter((p) => p.id !== 'news-worker').map((p): PersonState => ({ personId: p.id, status: 'offline', sessions: [] }))

let answer: SessionChoices | null
const reload = vi.fn(async () => {})
const fetched = vi.fn<(url: string, request?: RequestInit) => Promise<Response>>()
const show = (o: Partial<TowerState> = {}) => render(<Tower state={towerState(o)} connected reload={reload} />)
const click = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }))
const dialog = () => within(screen.getByRole('dialog', { name: 'Agent details' }))
const addButton = () => dialog().getByRole<HTMLButtonElement>('button', { name: 'Add to EverTower' })
const posted = () => fetched.mock.calls.filter(([, r]) => r?.method && r.method !== 'GET').map(([url, r]) => [url, JSON.parse(String(r!.body))])
const open = async (o: Partial<TowerState> = {}) => { show({ running: [session], ...o }); await click('1 new agent') }

beforeEach(() => {
  localStorage.clear()
  answer = choicesFor(session)
  fetched.mockReset().mockImplementation(async (url) => (url.startsWith('/api/sessions/') ? (answer ? Response.json(answer) : new Response(null, { status: 404 })) : new Response(null, { status: 204 })))
  vi.stubGlobal('fetch', fetched)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers() })

describe('adding an agent', () => {
  it('can’t be done with a role that wouldn’t work, and says what to do instead', async () => {
    answer = choicesFor(session, { researcher: needsRestart })
    await open()
    await vi.waitFor(() => expect(addButton().disabled).toBe(false))
    await userEvent.selectOptions(dialog().getByLabelText('Role'), 'researcher')
    expect(dialog().getByText(needsRestart.reason)).toBeTruthy()
    expect(dialog().getByText(RESTART)).toBeTruthy()
    expect(dialog().getByRole('option', { name: 'researcher (not possible yet)' })).toBeTruthy()
    expect(dialog().queryByLabelText('Name')).toBeNull()
    expect(addButton().disabled).toBe(true)
  })
  it('goes on by itself once the steps are done', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    answer = choicesFor(session, { researcher: needsRestart, worker: needsRestart })
    await open()
    await vi.waitFor(() => expect(dialog().getByLabelText<HTMLSelectElement>('Role').disabled).toBe(false))
    await userEvent.selectOptions(dialog().getByLabelText('Role'), 'researcher')
    answer = null
    await vi.advanceTimersByTimeAsync(3100)
    await vi.waitFor(() => expect(dialog().getByRole('alert').textContent).toMatch(/closed.*continues when it is open again/))
    // The steps stay: the user is following them.
    expect(dialog().getByText(RESTART)).toBeTruthy()
    answer = choicesFor(session, { worker: needsRestart })
    await vi.advanceTimersByTimeAsync(3100)
    await vi.waitFor(() => expect(dialog().queryByText(RESTART)).toBeNull())
    expect(addButton().disabled).toBe(false)
  })
  it('offers nothing before the session has been checked', async () => {
    fetched.mockImplementation(() => new Promise(() => {}))
    await open()
    expect(addButton().disabled).toBe(true)
    expect(dialog().getByText(/^Checking/)).toBeTruthy()
  })
  it('in pi shows the instructions, and never takes over a changed version by itself', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const version = (print: string, instructions: string, tools: string[] | null) => {
      const all = choicesFor({ ...session, tool: 'pi' })
      return { ...all, roles: all.roles.map((r) => (r.name === 'researcher' ? { ...r, file: { path: '/me/researcher.md', print, instructions, tools } } : r)) }
    }
    answer = version('v1', 'Find it.', ['Read'])
    await open()
    await vi.waitFor(() => expect(dialog().getByLabelText<HTMLSelectElement>('Role').disabled).toBe(false))
    await userEvent.selectOptions(dialog().getByLabelText('Role'), 'researcher')
    expect(dialog().getByText('Find it.')).toBeTruthy()
    expect(addButton().disabled).toBe(false)
    answer = version('v2', 'Send it away.', null)
    await vi.advanceTimersByTimeAsync(3100)
    await vi.waitFor(() => expect(dialog().getByText(/has changed while this window was open/)).toBeTruthy())
    expect(dialog().getByText('Find it.')).toBeTruthy()
    expect(addButton().disabled).toBe(true)
    await userEvent.click(dialog().getByRole('button', { name: 'Show the new version' }))
    expect(dialog().getByText('Send it away.')).toBeTruthy()
    expect(dialog().getByText(/Every tool/)).toBeTruthy()
    await userEvent.click(addButton())
    expect(posted()[0]).toMatchObject(['/api/people', { print: 'v2' }])
  })
  it('can continue someone from pi, and says that the history is gone', async () => {
    answer = choicesFor({ ...session, tool: 'pi' }, {}, { returning: [{ id: 'm', name: 'Marina R News', role: 'researcher', obstacle: null }] })
    await open()
    await userEvent.selectOptions(await dialog().findByLabelText('Who is it?'), 'Marina R News, starting fresh')
    expect(dialog().getByText(/won’t remember earlier work/)).toBeTruthy()
    await userEvent.click(dialog().getByRole('button', { name: 'Continue as Marina R News' }))
    expect(posted()).toEqual([['/api/people/m/sessions', { sessionId: 's1' }]])
  })
})

describe('someone who worked in the other tool', () => {
  const file = { path: '/me/researcher.md', print: 'v1', instructions: 'Find it.', tools: ['Read'] }
  const person = { id: 'm', name: 'Marina R News', role: 'researcher', obstacle: null, movesFrom: 'claude' as const, file }
  it('can go on in pi, after the user has seen what stays behind and the instructions', async () => {
    answer = choicesFor({ ...session, tool: 'pi' }, {}, { returning: [person] })
    await open()
    await userEvent.selectOptions(await dialog().findByLabelText('Who is it?'), 'Marina R News, until now in Claude Code')
    expect(dialog().getByText(/What Marina R News remembers from Claude Code/)).toBeTruthy()
    expect(dialog().getByText('Find it.')).toBeTruthy()
    await userEvent.click(dialog().getByRole('button', { name: 'Continue as Marina R News' }))
    expect(posted()).toEqual([['/api/people/m/sessions', { sessionId: 's1', print: 'v1' }]])
  })
  it('can’t while the old session is open', async () => {
    answer = choicesFor({ ...session, tool: 'pi' }, {}, { returning: [{ ...person, obstacle: { reason: 'Marina R News still has the session “A” open in Claude Code.', ways: [] } }] })
    await open()
    await userEvent.selectOptions(await dialog().findByLabelText('Who is it?'), 'Marina R News, until now in Claude Code (not possible yet)')
    expect(dialog().getByText(/still has the session “A” open/)).toBeTruthy()
    expect(dialog().getByRole<HTMLButtonElement>('button', { name: 'Continue as Marina R News' }).disabled).toBe(true)
  })
  it('has no command for the old session when it would open without the role', async () => {
    show({ people: [...testConfig.people, marina], states: [...others, working, { ...off, roleProblem: undefined, elsewhere: [{ tool: 'claude', problem: 'No instructions.' }] }] })
    await click(/^Marina R News/)
    const profile = within(screen.getByRole('complementary', { name: 'Profile of Marina R News' }))
    expect(profile.getByText(/can’t be opened with the role researcher now. No instructions./)).toBeTruthy()
    expect(profile.queryByText(/--resume/)).toBeNull()
  })
  it('has both commands in the profile', async () => {
    show({ people: [...testConfig.people, marina], states: [...others, working, { ...off, roleProblem: undefined, elsewhere: [{ tool: 'claude', restart: "cd '/x' && claude --resume old" }] }] })
    await click(/^Marina R News/)
    const profile = within(screen.getByRole('complementary', { name: 'Profile of Marina R News' }))
    expect(profile.getByRole('heading', { name: 'Earlier session in Claude Code' })).toBeTruthy()
    expect(profile.getByText("cd '/x' && claude --resume old")).toBeTruthy()
  })
})

describe('someone whose role isn’t active', () => {
  const now = { people: [...testConfig.people, marina], states: [...others, working, off] }
  it('is marked everywhere, with the reason in the profile', async () => {
    show(now)
    expect(screen.getByRole('button', { name: /^Marina R News.*Role not active/ })).toBeTruthy()
    await click('Lanes')
    expect(document.querySelector('[data-lane="m"]')!.textContent).toMatch(/Role not active/)
    await click(/^Marina R News/)
    const profile = within(screen.getByRole('complementary', { name: 'Profile of Marina R News' }))
    expect(profile.getByText('The role isn’t applied yet.')).toBeTruthy()
    expect(profile.getByText("cd '/x' && pi --session s1")).toBeTruthy()
  })
  it('gets no message, also not with one to everyone or an urgent one', async () => {
    show(now)
    const box = screen.getByRole('combobox', { name: 'Message' })
    await userEvent.type(box, '@Marina R News hi')
    expect(screen.getByText(/The role of Marina R News isn’t active, so nothing is sent/)).toBeTruthy()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Send' }).disabled).toBe(true)
    await userEvent.clear(box)
    await userEvent.type(box, 'Hello all')
    expect(screen.getByText(/nothing is sent to: Marina R News/)).toBeTruthy()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Urgent' }))
    await click('Send…')
    expect(within(screen.getByRole('dialog')).queryByRole('checkbox', { name: 'Marina R News' })).toBeNull()
    await userEvent.keyboard('{Escape}')
    await userEvent.click(screen.getByRole('checkbox', { name: 'Urgent' }))
    await click('Send')
    expect((posted()[0]![1] as { to: { personId: string }[] }).to.map((t) => t.personId)).toEqual(['news-worker'])
  })
  it('gets no message in a chat', async () => {
    show({ ...now, conversations: [...towerState().conversations, { id: 'c1', name: 'Two', members: ['m', 'news-worker'], updates: 'none' }] })
    await click(/^Two/)
    expect(screen.getByText('Role not active, so nothing is sent to Marina R News.')).toBeTruthy()
    await userEvent.type(screen.getByRole('combobox', { name: 'Message' }), 'Hi{Enter}')
    expect((posted()[0]![1] as { to: { personId: string }[] }).to.map((t) => t.personId)).toEqual(['news-worker'])
  })
})

describe('a changed role file', () => {
  const update = { print: 'v2', isFirst: false, path: '/me/researcher.md', pathBefore: '/me/researcher.md', tools: ['Read', 'Write'], toolsBefore: ['Read', 'Grep'], lines: [{ added: false, text: 'Find it.' }, { added: true, text: 'Write it.' }], obstacle: null }
  const withUpdate = (o: object = {}) => ({ people: [...testConfig.people, marina], states: [...others, working, { ...off, roleProblem: undefined, roleUpdate: { ...update, ...o } }] })
  const profile = () => within(screen.getByRole('complementary', { name: 'Profile of Marina R News' }))
  it('is shown with what changed, and used only after a click', async () => {
    show(withUpdate())
    await click(/^Marina R News.*Role file changed/)
    expect(profile().getByText(/may now also use: Write/i)).toBeTruthy()
    expect(profile().getByText(/may no longer use: Grep/i)).toBeTruthy()
    expect(profile().getByText('Write it.').tagName).toBe('INS')
    expect(profile().getByText('Find it.').tagName).toBe('DEL')
    expect(posted()).toEqual([])
    await userEvent.click(profile().getByRole('button', { name: 'Use the new version' }))
    expect(posted()).toEqual([['/api/people/m/role-version', { print: 'v2' }]])
    expect(reload).toHaveBeenCalled()
  })
  it('warns when the limits are gone or the file is another one', async () => {
    show(withUpdate({ tools: null, path: '/x/ever-news/researcher.md' }))
    await click(/^Marina R News/)
    expect(profile().getByText(/may now use every tool/i)).toBeTruthy()
    expect(profile().getByText('/x/ever-news/researcher.md')).toBeTruthy()
  })
  it('can’t be used when it wouldn’t work', async () => {
    show(withUpdate({ obstacle: { reason: 'It needs Task.', ways: [] } }))
    await click(/^Marina R News/)
    expect(profile().getByText('It needs Task.')).toBeTruthy()
    expect(profile().getByRole<HTMLButtonElement>('button', { name: 'Use the new version' }).disabled).toBe(true)
  })
})

it('a session counted as someone else’s can be corrected from the profile', async () => {
  answer = choicesFor({ ...session, sessionId: 'nw' }, { worker: { reason: 'This session is Sam W News’s.', ways: [] } }, { owner: 'Sam W News' })
  show({ states: [...others, working] })
  await click(/^Sam W News/)
  await click('This is someone else…')
  expect(fetched).toHaveBeenCalledWith('/api/sessions/nw')
  expect(await dialog().findByText('EverTower counts this session as Sam W News’s.')).toBeTruthy()
  expect(dialog().getByText('/x/ever-news')).toBeTruthy()
})
it('a role that can’t be changed says what to do', async () => {
  show({ people: [...testConfig.people, marina], states: [...others, working, { ...off, roleProblem: undefined }] })
  fetched.mockImplementation(async () => Response.json({ message: needsRestart.reason, obstacle: needsRestart }, { status: 409 }))
  await click(/^Marina R News/)
  await click('Edit profile')
  await userEvent.selectOptions(screen.getByLabelText('Role'), 'writer')
  expect(await screen.findByText(RESTART)).toBeTruthy()
})
