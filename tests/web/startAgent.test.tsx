// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { PersonState } from '../../src/shared/types.ts'
import { Tower } from '../../src/web/App.tsx'
import { towerState } from '../items.ts'

const posts: string[] = []
let problem: string | null
beforeEach(() => {
  posts.length = 0
  problem = null
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { method: string }) => {
    if (init?.method !== 'POST') return Response.json({})
    posts.push(url)
    return problem ? Response.json({ message: problem }, { status: 409 }) : new Response(null, { status: 204 })
  }))
})
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals() })
const asleep = { sessionId: 'a', name: 'Work', lastUsed: '2027-01-02T09:00:00.000Z' }
const consoles = [{ name: 'Work', status: 'idle' as const, attachId: null, sessionId: 'a' }]
const show = async (o: Partial<PersonState>) => {
  render(<Tower state={towerState({ states: [{ personId: 'admin-worker', status: 'offline', sessions: [], ...o }] })} connected reload={async () => {}} />)
  await userEvent.click(screen.getAllByRole('button', { name: /Alex W Admin/ })[0]!)
  await screen.findByRole('complementary', { name: 'Profile of Alex W Admin' })
}

it('starts someone who is offline with one click', async () => {
  await show({ asleep })
  await userEvent.click(screen.getByRole('button', { name: 'Start Alex W Admin' }))
  expect(posts).toEqual(['/api/people/admin-worker/start'])
})
it('restarts only after a second click that says what happens', async () => {
  await show({ status: 'idle', sessions: ['Work'], consoles })
  await userEvent.click(screen.getByRole('button', { name: 'Restart' }))
  expect(posts).toEqual([])
  expect(screen.getByText(/Its terminal window is no longer used/)).toBeTruthy()
  await userEvent.click(screen.getByRole('button', { name: 'Yes, restart' }))
  expect(posts).toEqual(['/api/people/admin-worker/restart'])
  expect(screen.queryByRole('button', { name: 'Yes, restart' })).toBeNull()
})
it('says why it didn’t work', async () => {
  problem = 'The agent didn’t wake up in time.'
  await show({ asleep })
  await userEvent.click(screen.getByRole('button', { name: 'Start Alex W Admin' }))
  expect((await screen.findByRole('alert')).textContent).toBe(problem)
})
it('can’t restart someone who is working', async () => {
  await show({ status: 'working', sessions: ['Work'], consoles: [{ ...consoles[0]!, status: 'working' }] })
  expect((screen.getByRole('button', { name: 'Restart' }) as HTMLButtonElement).disabled).toBe(true)
})
it('offers neither for pi, several sessions, or a lost role', async () => {
  for (const o of [{ status: 'idle', sessions: ['Work'], consoles: [{ ...consoles[0]!, tool: 'pi' }] }, { status: 'idle', sessions: ['A', 'B'], consoles: [consoles[0]!, { ...consoles[0]!, sessionId: 'b' }] }, { asleep, roleProblem: { reason: 'x', ways: [] } }, {}] as Partial<PersonState>[]) {
    await show(o)
    expect(screen.queryByRole('button', { name: /^(Start Alex|Restart$)/ })).toBeNull()
    cleanup()
  }
})
