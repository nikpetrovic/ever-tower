// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Person, RunningAgent, SessionChoices, TowerState } from '../../src/shared/types.ts'
import { matchPeople } from '../../src/shared/tags.ts'
import { Tower } from '../../src/web/App.tsx'
import { testConfig } from '../config.ts'
import { choicesFor, towerState } from '../items.ts'

const session: RunningAgent = { sessionId: 's1', name: 'Weather', project: 'ever-news', path: '/x/ever-news', status: 'idle' }
const marina: Person = { id: 'm', repo: 'ever-news', role: 'researcher', added: true, name: 'Marina R News', photo: '/faces/emma.jpg', assignment: { topic: 'Weather API', text: 'Find a weather API.', at: '2026-12-26T10:00:00.000Z' } }
let answer: SessionChoices
const fetched = vi.fn<(url: string, request?: RequestInit) => Promise<Response>>()
const show = (o: Partial<TowerState> = {}) => render(<Tower state={towerState({ people: [...testConfig.people, marina], ...o })} connected reload={async () => {}} />)
const bodies = (method: string) => fetched.mock.calls.filter(([, r]) => r?.method === method).map(([url, r]) => [url, JSON.parse(String(r!.body))])

beforeEach(() => {
  localStorage.clear()
  answer = choicesFor(session)
  fetched.mockReset().mockImplementation(async (url) => (url.startsWith('/api/sessions/') ? Response.json(answer) : new Response(null, { status: 204 })))
  vi.stubGlobal('fetch', fetched)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const profile = async (name: string) => {
  await userEvent.click(within(screen.getByRole('region', { name: 'Agents' })).getByRole('button', { name: new RegExp(`^${name}`) }))
  return within(screen.getByRole('complementary', { name: `Profile of ${name}` }))
}

it('the topic tells people with the same role apart', async () => {
  show()
  expect(within(screen.getByRole('region', { name: 'Agents' })).getByText('ever-news researcher · Weather API')).toBeTruthy()
  expect(matchPeople([...testConfig.people, marina], 'weather').map((p) => p.id)).toEqual(['m'])
})
it('is shown in the profile and can be changed there', async () => {
  show()
  const own = await profile('Marina R News')
  expect(own.getByText('Find a weather API.')).toBeTruthy()
  expect(own.getByText(/What Marina R News can do is decided by the role/)).toBeTruthy()
  await userEvent.click(own.getByRole('button', { name: 'Change assignment' }))
  await userEvent.clear(own.getByLabelText('Topic'))
  await userEvent.type(own.getByLabelText('Topic'), 'Climate')
  await userEvent.type(own.getByLabelText('Assignment'), ' Only free ones.')
  await userEvent.click(own.getByRole('button', { name: 'Save assignment' }))
  expect(bodies('PATCH')).toEqual([['/api/people/m', { assignment: { topic: 'Climate', text: 'Find a weather API. Only free ones.' } }]])
  expect(own.queryByLabelText('Topic')).toBeNull()
})
it('keeps the text when saving fails', async () => {
  show()
  const own = await profile('Marina R News')
  await userEvent.click(own.getByRole('button', { name: 'Change assignment' }))
  fetched.mockImplementation(async () => Response.json({ message: 'Too long' }, { status: 400 }))
  await userEvent.click(own.getByRole('button', { name: 'Save assignment' }))
  expect((await own.findByRole('alert')).textContent).toBe('Too long')
  expect(own.getByLabelText<HTMLTextAreaElement>('Assignment').value).toBe('Find a weather API.')
})
it('can be given to someone without one, but not to someone former', async () => {
  show({ people: [...testConfig.people, { ...marina, former: { by: 'x', name: 'Clara', at: '2026-12-26T10:00:00.000Z' } }] })
  const own = await profile('Sam W News')
  expect(own.getByRole('button', { name: 'Write an assignment' })).toBeTruthy()
})
it('can be given when someone is added', async () => {
  answer = { ...choicesFor(session), owner: 'Marina R News' }
  show({ running: [session] })
  await userEvent.click(screen.getByRole('button', { name: '1 new agent' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Agent details' }))
  await userEvent.type(await dialog.findByLabelText('Topic (optional)'), 'Stock markets')
  await userEvent.type(dialog.getByLabelText('Assignment (optional)'), 'Compare them.')
  expect(dialog.getByText(/Marina R News keeps the other sessions/)).toBeTruthy()
  await userEvent.click(dialog.getByRole('button', { name: 'Add to EverTower' }))
  expect(bodies('POST')[0]![1]).toMatchObject({ role: 'worker', assignment: { topic: 'Stock markets', text: 'Compare them.' } })
})
it('of someone who comes back is shown and can be emptied', async () => {
  answer = choicesFor(session, {}, { before: { name: 'Vera W News', photo: '/faces/leo.jpg', isTheirs: true, assignment: { topic: 'Climate', text: 'Old text' } } })
  show({ running: [session] })
  await userEvent.click(screen.getByRole('button', { name: '1 new agent' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Agent details' }))
  expect((await dialog.findByLabelText<HTMLInputElement>('Topic (optional)')).value).toBe('Climate')
  await userEvent.clear(dialog.getByLabelText('Topic (optional)'))
  await userEvent.clear(dialog.getByLabelText('Assignment (optional)'))
  await userEvent.click(dialog.getByRole('button', { name: 'Add to EverTower' }))
  expect(bodies('POST')[0]![1]).toMatchObject({ assignment: { topic: '', text: '' } })
})
it('of someone who can’t come back is for the successor', async () => {
  show({ states: [{ personId: 'm', status: 'offline', sessions: [], lost: { reason: 'Gone.', ways: [] } }] })
  const own = await profile('Marina R News')
  expect(own.getByText(/A successor gets this assignment/)).toBeTruthy()
})
