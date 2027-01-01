// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Item, Person, Status } from '../../src/shared/types.ts'
import { Pending } from '../../src/web/Pending.tsx'
import { DirectoryContext } from '../../src/web/people.tsx'
import { reply } from '../items.ts'

const alex: Person = { id: 'alex', repo: 'ever-admin', role: 'worker', name: 'Alex', photo: '/x.jpg' }
const NOW = Date.UTC(2027, 0, 1, 12)
const asked = (o: object = {}, minutes = 0): Item => ({ ...reply('alex', 'Why?', { state: 'read', ...o }), at: new Date(NOW - minutes * 60_000).toISOString() })
const show = (status: Status | null, message = asked()) => render(
  <DirectoryContext value={{ people: [alex], everyone: [alex], states: status ? [{ personId: 'alex', status, sessions: ['a'] }] : [], yourPhoto: null, openPerson: () => {} }}>
    <Pending message={message} person={alex} what="question" />
  </DirectoryContext>)
const line = () => screen.getByRole('status').textContent
const dots = () => document.querySelector('.dots') !== null
beforeEach(() => { vi.useFakeTimers({ now: NOW }) })
afterEach(() => { cleanup(); vi.useRealTimers() })

it.each([
  ['working', {}, 'Alex is working on your question.', true],
  ['working', { state: 'sent' }, 'Alex is busy and reads your question after the current step.', true],
  ['idle', { state: 'sent' }, 'Alex hasn’t read your question yet.', false],
  ['idle', { state: 'sending' }, 'Your question is on its way to Alex.', true],
  ['waiting', {}, 'Alex waits for you in the console.', false],
  ['idle', {}, 'Alex has read your question, but isn’t working on it now.', false],
  ['offline', {}, 'Alex isn’t running at the moment.', false],
  [null, {}, 'Alex isn’t running at the moment.', false],
] as const)('says what happens when the agent is %s and the message is %o', (status, o, text, moves) => {
  show(status, asked(o))
  expect([line(), dots()]).toEqual([text, moves])
})
it.each(['failed', 'unknown'] as const)('says nothing when the message is %s', (state) => {
  show('working', asked({ state }))
  expect(screen.queryByRole('status')).toBeNull()
})
it('says how long ago it was, and counts on', () => {
  show('working', asked())
  expect(screen.getByText('just now')).toBeTruthy()
  act(() => { vi.advanceTimersByTime(2 * 60_000) })
  expect(screen.getByText('2 min ago')).toBeTruthy()
})
