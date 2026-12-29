import { describe, expect, it } from 'vitest'
import { asksOf, placeOf, toolOf } from '../../src/shared/asks.ts'
import type { Asleep, PersonState, Status } from '../../src/shared/types.ts'
import { closing, noteToYou } from '../items.ts'

describe('asksOf', () => {
  it.each([
    ['Built it.\n\nShould I start the next part?', ['Should I start the next part?']],
    ['Done.\n\n**One question is still open:** should colours stay? I recommend yes.', ['**One question is still open:** should colours stay?']],
    ['Two things:\n1. Keep the border?\n2. Which size? Small is safer.\n\nThe rest is finished.', ['Keep the border?', 'Which size?']],
    ['Ready.\n\nPR #4 is waiting for your check and merge.', ['PR #4 is waiting for your check and merge.']],
    ['Ready.\n\nPlease confirm the colour.', ['Please confirm the colour.']],
  ])('finds what is asked at the end of %j', (text, asks) => {
    expect(asksOf(text)).toEqual(asks)
  })
  it.each([
    'Everything is merged and nothing is waiting on you.',
    'You have no open questions left.',
    'I used a dash. Tell me if you’d rather have a space.',
    'Fixed `a ? b : c` and the link /x?y=1.',
    'Why was it slow? A missing index.\n\nI added one.\n\nTests pass.\n\nIt is merged.',
    'Built.\n\n```\nReally?\n```',
  ])('finds nothing in %j', (text) => {
    expect(asksOf(text)).toEqual([])
  })
})

describe('placeOf', () => {
  const state = (status: Status = 'idle', sessionId = 'news-worker-session'): PersonState =>
    ({ personId: 'news-worker', status, sessions: ['Rain'], consoles: [{ name: 'Rain', status, attachId: null, sessionId }] })
  const place = (text: string, s = state()) => placeOf(closing('news-worker', text, { forYou: 'open' }), s)

  it('is here for decisions', () => {
    expect(place('Should the card keep its place?')).toMatchObject({ place: 'here' })
  })
  it('is the console for everything that needs an approval', () => {
    expect(place('Do you want me to commit this, push it and merge it?')).toMatchObject({ place: 'console', why: 'approval', actions: ['commit', 'push', 'merge'] })
    expect(place('Next I would delete the old branch.\n\nShall I go ahead?')).toMatchObject({ place: 'console', why: 'approval', actions: ['delete'] })
    expect(place('It is merged and pushed.\n\nShould I start part 2?')).toMatchObject({ place: 'here' })
  })
  it('is both when only some of the questions need an approval', () => {
    expect(place('Should the card keep its place?\n\nShould I merge PR #4?')).toMatchObject({ place: 'both', actions: ['merge'] })
  })
  it('is the console when the agent says so, when a prompt is open there, and when the session is closed', () => {
    expect(place('Please confirm this in the ever-admin session.')).toMatchObject({ place: 'console', why: 'elsewhere' })
    expect(place('Which colour?', state('waiting'))).toMatchObject({ place: 'console', why: 'prompt' })
    expect(place('Which colour?', state('idle', 'another'))).toMatchObject({ place: 'console', why: 'closed' })
    expect(placeOf(noteToYou('news-liaison', 'Which colour?'), undefined)).toBeNull()
  })
  it('is here for approvals too when the agent takes a message as typed by the user', () => {
    const ask = (text: string, s = state()) => placeOf(closing('news-worker', text, { forYou: 'open' }), s, 'pi')
    expect(ask('Should I merge it?')).toMatchObject({ place: 'here', actions: [] })
    expect(ask('Please confirm this in the console.')).toMatchObject({ place: 'console', why: 'elsewhere' })
    expect(ask('Should I merge it?', state('idle', 'another'))).toMatchObject({ place: 'console', why: 'closed' })
  })
  it('is here when an answer wakes the session that asked, except for approvals', () => {
    const asleep: PersonState & { asleep: Asleep } = { ...state(), sessions: [], consoles: [], asleep: { sessionId: 'news-worker-session', name: 'Rain', lastUsed: '2026-01-02T10:00:00.000Z' } }
    expect(place('Which colour?', asleep)).toMatchObject({ place: 'here', wakes: true })
    expect(place('Should I merge it?', asleep)).toMatchObject({ place: 'console', why: 'approval', wakes: true })
    expect(place('Which colour?', { ...asleep, asleep: { ...asleep.asleep, sessionId: 'another' } })).toMatchObject({ place: 'console', why: 'closed', wakes: false })
    expect(placeOf({ ...noteToYou('news-worker', 'Which colour?'), forYou: 'open' }, asleep)).toMatchObject({ place: 'here', wakes: true })
  })
  it('works for notes too, which can be read by any session of their author', () => {
    const note = { ...noteToYou('news-worker', 'Which colour?'), forYou: 'open' as const }
    expect(placeOf(note, state())).toMatchObject({ place: 'here' })
    expect(placeOf(note, { ...state(), sessions: [], consoles: [] })).toMatchObject({ place: 'console', why: 'closed' })
  })
})

it('goes by the tool of the session, also after its author moved to the other one', () => {
  const max = { id: 'm', repo: 'x', role: 'worker', name: 'Max', photo: '', tool: 'pi' as const }
  const old = closing('m', 'Shall I push it?', { forYou: 'open' })
  expect(toolOf({ ...old, sessionId: 's' }, max)).toBeUndefined()
  expect(toolOf({ ...old, sessionId: 's', tool: 'pi' }, { ...max, tool: undefined })).toBe('pi')
  expect(toolOf({ ...noteToYou('m', 'Which?'), sessionId: undefined }, max)).toBe('pi')
})

describe('a report asks nothing', () => {
  it.each([
    'I found no way to cause it. If it happens again after reloading, tell me which view you were in, because then there\'s another cause.',
    'If anything looks wrong, let me know.',
    'If you see this again, please tell me which tab was open.',
    'Claude Code agents still need your approval in their console.',
  ])('%s', (text) => expect(asksOf(text)).toEqual([]))
  it.each([
    'If you agree, please confirm.',
    'When you have looked at it, tell me which one you want.',
    'If the colour is right, tell me which size you want.',
    'If this looks good, let me know.',
    'If that works for you, please confirm.',
    'The liaison still needs your approval.',
    'PR #4 needs your check.',
    'Tell me which view you were in.',
    'If it happens again, shall I restart it?',
  ])('but still: %s', (text) => expect(asksOf(text).length).toBeGreaterThan(0))
})
