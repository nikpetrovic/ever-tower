// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { OpenSession } from '../../src/shared/duplicates.ts'
import type { Person, PersonState } from '../../src/shared/types.ts'
import { DirectoryContext } from '../../src/web/people.tsx'
import { ClosedSessions, DuplicatesDialog, ManySessions } from '../../src/web/Duplicates.tsx'

const sam: Person = { id: 'sam', repo: 'ever-news', role: 'worker', name: 'Sam W News', photo: '/x.jpg' }
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString()
const session = (sessionId: string, o: Partial<OpenSession> = {}): OpenSession =>
  ({ sessionId, name: sessionId, status: 'idle', tool: 'claude', lastActive: ago(50), task: null, asks: false, said: null, blocked: null, command: `claude --resume ${sessionId}`, ...o })
const resumed = session('Resumed', { task: 'Show sports', lastActive: ago(2) })
const greeting = session('greeting', { said: 'The pull request is merged.' })
let sessions: OpenSession[], problem: string | null
const fetched = vi.fn(async (_url: string, init?: { method?: string; body?: string }) => {
  if (!init?.method || init.method === 'GET') return Response.json({ sessions })
  if (problem) return Response.json({ message: problem }, { status: 409 })
  const { keep } = JSON.parse(init.body!)
  sessions = sessions.filter((s) => s.sessionId === keep)
  return new Response(null, { status: 204 })
})
const state: PersonState = { personId: 'sam', status: 'idle', sessions: ['Resumed', 'greeting'] }
const choose = vi.fn(), showSessions = vi.fn(), onClose = vi.fn()
const within_ = (child: React.ReactNode, states = [state]) => render(<DirectoryContext value={{ people: [sam], everyone: [sam], states, yourPhoto: null, openPerson: () => {}, chooseSession: choose, showSessions }}>{child}</DirectoryContext>)
const click = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }))
const entry = (name: string) => within(screen.getByRole('listitem', { name }))

beforeEach(() => { sessions = [greeting, resumed]; problem = null; localStorage.clear(); vi.stubGlobal('fetch', fetched) })
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals() })

it('is offered only to someone with several sessions', async () => {
  within_(<ManySessions person={sam} />)
  await click('2 open sessions')
  expect(showSessions).toHaveBeenCalledWith('sam')
  cleanup()
  within_(<ManySessions person={sam} />, [{ ...state, sessions: ['one'] }])
  expect(screen.queryByRole('button')).toBeNull()
})
it('shows what each one does, and recommends one', async () => {
  within_(<DuplicatesDialog person={sam} onClose={onClose} />)
  expect(await screen.findByText('Sam W News has 2 open sessions')).toBeTruthy()
  expect(entry('Resumed').getByText('Recommended')).toBeTruthy()
  expect(entry('Resumed').getByText(/Works on “Show sports”/)).toBeTruthy()
  expect(entry('Resumed').getByText(/2 min ago/)).toBeTruthy()
  expect(entry('greeting').getByText('The pull request is merged.')).toBeTruthy()
  expect(entry('greeting').queryByText('Recommended')).toBeNull()
})
it('closes the other one only after a confirmation, and says how to open it again', async () => {
  within_(<DuplicatesDialog person={sam} onClose={onClose} />)
  await screen.findByText('Recommended')
  await userEvent.click(entry('Resumed').getByRole('button', { name: 'Keep this one' }))
  expect(fetched.mock.calls.every(([, init]) => init?.method !== 'POST')).toBe(true)
  expect(screen.getByText(/“greeting” will be closed/)).toBeTruthy()
  await click('Back')
  await userEvent.click(entry('Resumed').getByRole('button', { name: 'Keep this one' }))
  await click('Close “greeting”')
  const [url, init] = fetched.mock.calls.find(([, i]) => i?.method === 'POST')!
  expect([url, JSON.parse(init!.body!)]).toEqual(['/api/people/sam/sessions/close', { keep: 'Resumed', close: ['greeting'] }])
  expect(choose).toHaveBeenCalledWith('sam', 'Resumed')
  expect(await screen.findByText(/“greeting” is closed/)).toBeTruthy()
  await click('Open again')
  expect(screen.getByText('claude --resume greeting')).toBeTruthy()
  cleanup()
  within_(<ClosedSessions person={sam} />)
  expect(screen.getByText(/“greeting” is closed/)).toBeTruthy()
  cleanup()
  within_(<ClosedSessions person={sam} />, [{ ...state, consoles: [{ name: 'greeting', status: 'idle', attachId: null, sessionId: 'greeting' }] }])
  expect(screen.queryByText('Closed by you')).toBeNull()
})
it('warns when the other one waits for an answer', async () => {
  sessions = [{ ...greeting, asks: true }, resumed]
  within_(<DuplicatesDialog person={sam} onClose={onClose} />)
  await screen.findByText('Recommended')
  await userEvent.click(entry('Resumed').getByRole('button', { name: 'Keep this one' }))
  expect(screen.getByText(/“greeting” waits for your answer/)).toBeTruthy()
})
it('can’t close one that is at work, and says why', async () => {
  sessions = [greeting, { ...resumed, status: 'working', blocked: 'It is working.' }]
  within_(<DuplicatesDialog person={sam} onClose={onClose} />)
  await screen.findByText('Recommended')
  expect(entry('greeting').getByRole<HTMLButtonElement>('button', { name: 'Keep this one' }).disabled).toBe(true)
  expect(entry('greeting').getByText(/“Resumed” can’t be closed now. It is working./)).toBeTruthy()
  expect(entry('Resumed').getByRole<HTMLButtonElement>('button', { name: 'Keep this one' }).disabled).toBe(false)
})
it('says what went wrong, and looks again', async () => {
  problem = 'A command is still running in it.'
  within_(<DuplicatesDialog person={sam} onClose={onClose} />)
  await screen.findByText('Recommended')
  await userEvent.click(entry('Resumed').getByRole('button', { name: 'Keep this one' }))
  await click('Close “greeting”')
  expect((await screen.findByRole('alert')).textContent).toContain('A command is still running in it.')
  expect(choose).not.toHaveBeenCalled()
  expect(entry('Resumed')).toBeTruthy()
})
