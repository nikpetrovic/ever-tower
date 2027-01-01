import Fastify from 'fastify'
import { beforeEach, expect, it, vi } from 'vitest'
import type { OpenSession } from '../../src/shared/duplicates.ts'
import type { Item, PersonState } from '../../src/shared/types.ts'
import { addSessions } from '../../src/server/sessionRoutes.ts'
import { closing } from '../items.ts'

const person = { id: 'news-worker', repo: 'ever-news', role: 'worker', name: 'Sam', photo: '/x.jpg' }
let states: PersonState[], items: Item[]
const close = vi.fn(async (_id: string): Promise<string | null> => null)
const look = vi.fn(async () => new Map([['a', { lastActive: '2027-01-01T11:00:00.000Z', blocked: null, cwd: "/new's" }], ['b', { lastActive: null, blocked: 'It is working.', cwd: null }]]))
const refreshStates = vi.fn(async () => {})
const task = { id: 't', repo: 'ever-news', title: 'Export', status: 'working', startedAt: '2027-01-01T10:00:00.000Z' }
const app = () => {
  const server = Fastify()
  addSessions(server, { store: { tasks: () => [task], people: () => [person], stepsBetween: () => [{ session: 'b', at: '2027-01-01T10:30:00.000Z', steps: [] }] } as never, collector: { states: () => states, items: () => items, refreshStates }, closer: { look, close } as never })
  return server
}
const post = (payload: object, id = 'news-worker') => app().inject({ method: 'POST', url: `/api/people/${id}/sessions/close`, payload })

beforeEach(() => {
  vi.clearAllMocks()
  const consoles = [{ name: 'One', status: 'idle' as const, attachId: null, sessionId: 'a' }, { name: 'Two', status: 'working' as const, attachId: null, sessionId: 'b' }, { name: 'Three', status: 'idle' as const, attachId: null, sessionId: 'c', tool: 'pi' as const }]
  states = [{ personId: 'news-worker', status: 'working', sessions: consoles.map((c) => c.name), consoles }]
  items = [closing('news-worker', 'Which one?', { id: 'q', sessionId: 'a', at: '2027-01-01T09:00:00.000Z', forYou: 'open' })]
})

it('says what each session does, and how to open it again', async () => {
  const { sessions } = (await app().inject('/api/people/news-worker/sessions')).json<{ sessions: OpenSession[] }>()
  expect(sessions).toMatchObject([
    { sessionId: 'a', task: null, asks: true, said: 'Which one?', blocked: null, command: "cd '/new'\\''s' && claude --resume a" },
    { sessionId: 'b', task: 'Export', asks: false, said: null, blocked: 'It is working.', command: null },
    { sessionId: 'c', tool: 'pi', blocked: expect.stringContaining('Close it in its terminal') },
  ])
})
it('closes only what was chosen', async () => {
  expect((await post({ keep: 'b', close: ['a', 'someone-else'] })).statusCode).toBe(204)
  expect(close.mock.calls).toEqual([['a']])
  expect(refreshStates).toHaveBeenCalledTimes(2)
})
it.each([
  ['the one to keep is gone', { keep: 'x', close: ['a'] }],
  ['it would close the one to keep', { keep: 'a', close: ['a'] }],
  ['one is in another tool', { keep: 'a', close: ['c'] }],
])('closes nothing when %s', async (_, body) => {
  expect((await post(body)).statusCode).toBe(409)
  expect(close).not.toHaveBeenCalled()
})
it('closes nothing of someone else', async () => {
  expect((await post({ keep: 'b', close: ['a'] }, 'news-liaison')).statusCode).toBe(409)
  expect(close).not.toHaveBeenCalled()
})
it('says which one is still open, and why', async () => {
  close.mockResolvedValueOnce('A command is still running in it.')
  const reply = await post({ keep: 'b', close: ['a'] })
  expect([reply.statusCode, reply.json().message]).toEqual([409, '“One” is still open. A command is still running in it.'])
  expect(refreshStates).toHaveBeenCalledTimes(2)
})
