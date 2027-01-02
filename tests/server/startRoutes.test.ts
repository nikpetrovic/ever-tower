import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Fastify from 'fastify'
import { beforeEach, expect, it, vi } from 'vitest'
import type { Woken } from '../../src/server/wake.ts'
import type { PersonState } from '../../src/shared/types.ts'
import { addStart } from '../../src/server/startRoutes.ts'

const cwd = mkdtempSync(join(tmpdir(), 'start-'))
let state: PersonState, seen: { lastActive: null; blocked: string | null; cwd: string | null }, isCandidate: boolean
const order: string[] = []
const close = vi.fn(async (id: string): Promise<string | null> => { order.push(`close ${id}`); return null })
const wake = vi.fn(async (id: string): Promise<Woken> => { order.push(`wake ${id}`); return { ok: true, name: 'Work' } })
const refreshStates = vi.fn(async () => {})
const server = () => {
  const app = Fastify()
  addStart(app, { store: { people: () => [{ id: 'sam', name: 'Sam W News' }], isOfCandidate: () => isCandidate } as never, collector: { states: () => [state], refreshStates }, closer: { close, look: async () => new Map([['a', seen]]) }, wake })
  return app
}
const call = async (what: 'start' | 'restart', app = server(), id = 'sam') => { const r = await app.inject({ method: 'POST', url: `/api/people/${id}/${what}` }); return [r.statusCode, r.body ? r.json().message : null] }
const open = (o: object = {}): PersonState => ({ personId: 'sam', status: 'idle', sessions: ['Work'], consoles: [{ name: 'Work', status: 'idle', attachId: null, sessionId: 'a', ...o }] })
beforeEach(() => {
  vi.clearAllMocks()
  order.length = 0
  isCandidate = false
  seen = { lastActive: null, blocked: null, cwd }
  state = { personId: 'sam', status: 'offline', sessions: [], asleep: { sessionId: 'a', name: 'Work', lastUsed: '2027-01-02T09:00:00.000Z' } }
})

it('starts the last session of someone who is offline', async () => {
  expect(await call('start')).toEqual([204, null])
  expect(order).toEqual(['wake a'])
  expect(refreshStates).toHaveBeenCalledTimes(2)
})
it('says why it didn’t start', async () => {
  wake.mockResolvedValueOnce({ ok: false, reason: 'The agent didn’t wake up in time.' })
  expect(await call('start')).toEqual([409, 'The agent didn’t wake up in time.'])
})
it('starts nobody who is open, has no earlier session, or has lost the role', async () => {
  for (const s of [open(), { personId: 'sam', status: 'offline', sessions: [] }, { ...state, roleProblem: { reason: 'The file is gone.', ways: [] } }] as PersonState[]) { state = s; expect((await call('start'))[0]).toBe(409) }
  expect((await call('start', server(), 'nobody'))[0]).toBe(404)
  expect(order).toEqual([])
})
it('restarts an open session: closes it, and continues the same one', async () => {
  state = open()
  expect(await call('restart')).toEqual([204, null])
  expect(order).toEqual(['close a', 'wake a'])
})
it('leaves a session alone while something goes on in it', async () => {
  state = open()
  close.mockResolvedValueOnce('It is working.')
  expect(await call('restart')).toEqual([409, 'Sam W News wasn’t restarted. It is working.'])
  expect(wake).not.toHaveBeenCalled()
})
it('closes nothing that it couldn’t start again', async () => {
  const cases: [PersonState, Partial<typeof seen>, boolean][] = [
    [open({ tool: 'pi' }), {}, false], [{ ...open(), sessions: ['A', 'B'], consoles: [...open().consoles!, ...open({ sessionId: 'b' }).consoles!] }, {}, false],
    [{ ...open(), roleProblem: { reason: 'x', ways: [] } }, {}, false], [open(), { cwd: join(cwd, 'gone') }, false], [open(), {}, true], [{ ...state }, {}, false],
  ]
  for (const [s, known, candidate] of cases) {
    state = s; seen = { lastActive: null, blocked: null, cwd, ...known }; isCandidate = candidate
    expect((await call('restart'))[0]).toBe(409)
  }
  expect(order).toEqual([])
})
it('says that someone is closed now when starting again fails', async () => {
  state = open()
  wake.mockResolvedValueOnce({ ok: false, reason: 'The agent didn’t wake up in time.' })
  expect(await call('restart')).toEqual([409, 'Sam W News is closed now, but didn’t start again. The agent didn’t wake up in time. Click Start to try again.'])
})
it('does it once when it is clicked twice', async () => {
  state = open()
  const app = server()
  const results = await Promise.all([call('restart', app), call('restart', app)])
  expect(results.map(([status]) => status).toSorted()).toEqual([204, 409])
  expect(order).toEqual(['close a', 'wake a'])
})
