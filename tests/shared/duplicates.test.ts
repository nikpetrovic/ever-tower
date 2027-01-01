import { expect, it } from 'vitest'
import { doingOf, recommended } from '../../src/shared/duplicates.ts'
import type { OpenSession } from '../../src/shared/duplicates.ts'

const session = (sessionId: string, o: Partial<OpenSession> = {}): OpenSession =>
  ({ sessionId, name: sessionId, status: 'idle', tool: 'claude', lastActive: '2027-01-01T12:00:00.000Z', task: null, asks: false, said: null, blocked: null, command: null, ...o })

it('recommends the one with the task, then one at work, then one that waits for the user, then the latest', () => {
  const [old, late] = [session('old', { lastActive: '2027-01-01T10:00:00.000Z' }), session('late')]
  expect(recommended([old, late])).toBe('late')
  expect(recommended([{ ...old, asks: true }, late])).toBe('old')
  expect(recommended([{ ...old, asks: true }, { ...late, status: 'working' }])).toBe('late')
  expect(recommended([{ ...old, task: 'Export' }, { ...late, status: 'working' }])).toBe('old')
  expect(recommended([session('a', { lastActive: null }), old])).toBe('old')
})
it('says what each one is doing', () => {
  expect(doingOf(session('a', { task: 'Export' }))).toBe('Works on “Export”')
  expect(doingOf(session('a', { status: 'working' }))).toBe('Is working right now')
  expect(doingOf(session('a', { asks: true }))).toBe('Waits for your answer')
  expect(doingOf(session('a'))).toBe('Has nothing to do')
})
