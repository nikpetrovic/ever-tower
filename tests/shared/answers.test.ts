import { describe, expect, it } from 'vitest'
import { asksAreVisible, readyAnswers } from '../../src/shared/answers.ts'
import { placeOf } from '../../src/shared/asks.ts'
import type { Status } from '../../src/shared/types.ts'
import { closing, noteToYou } from '../items.ts'

const state = (status: Status) => ({ personId: 'news-worker', status, sessions: ['Rain'], consoles: [{ name: 'Rain', status, attachId: null, sessionId: 'news-worker-session' }] })
const answers = (text: string, status: Status = 'idle', forYou: 'open' | 'done' = 'open') => {
  const item = closing('news-worker', text, { forYou })
  return readyAnswers(item, placeOf(item, state(status)))
}

describe('asksAreVisible', () => {
  const visible = (text: string) => asksAreVisible(closing('news-worker', text))
  const long = 'Built it with care. '.repeat(12)
  it('is true when the shortened message still has every question in full', () => {
    expect(visible('Should it stay?')).toBe(true)
    expect(visible(`${long}\n\nShould it stay? Is **small** enough?`)).toBe(true)
  })
  it.each([
    ['a question is left out', `${long}\n\nIs it red? Is it big? Is it new? Is it safe?`],
    ['a question is cut', `${long}\n\nShould it stay ${'very very '.repeat(20)}long?`],
    ['a question would show part of a password', `${long}\n\nShould I use password: "abc 123? ghi456" now?`],
    ['the question points to something above', `${long} I would remove the old list.\n\nShall I go ahead?`],
  ])('is false when %s', (_why, text) => {
    expect(visible(text)).toBe(false)
  })
})

describe('readyAnswers', () => {
  it.each([
    'Should the card keep its place?',
    'Built.\n\nWant me to start part 3?',
    'When a widget is switched off and later on again, should the app keep its place?',
    '**One question is still open:** should colours stay? I recommend yes.',
    'Separately, is it OK to start part 3?',
    'Please confirm the colour.',
    'I need your OK for the new colour.',
  ])('are yes and no for %j', (text) => {
    expect(answers(text)).toEqual(['Yes', 'No'])
  })
  it('answer several questions together', () => {
    expect(answers('Two things:\n1. Should the border stay?\n2. Is small enough?')).toEqual(['Yes to all', 'No to all'])
  })
  it.each([
    'Which size?',
    'Should it be small or large?',
    'What is left, and should I go on?',
    'How should the app show it?',
    '1. Should the border stay?\n2. Which size?',
    'Please tell me the size.',
    'Everything is finished.',
  ])('are missing when yes or no would not be an answer to %j', (text) => {
    expect(answers(text)).toEqual([])
  })
  it.each([
    'Should I merge PR 29 and start part 3?',
    '1. Should the border stay?\n2. Should I merge it?',
  ])('are missing when only the console can approve %j, except for pi', (text) => {
    expect(answers(text)).toEqual([])
    const item = closing('news-worker', text, { forYou: 'open' })
    expect(readyAnswers(item, placeOf(item, state('idle'), 'pi'))).toHaveLength(2)
  })
  it('are missing when a click could not answer', () => {
    expect(answers('Should it stay?', 'waiting')).toEqual([])
    expect(answers('Should it stay?', 'idle', 'done')).toEqual([])
    expect(answers('Should it stay? Please answer in the working session.')).toEqual([])
    const item = closing('news-worker', 'Should it stay?', { forYou: 'open' })
    expect(readyAnswers(item, placeOf(item, undefined))).toEqual([])
  })
  it('are there for notes too', () => {
    const note = { ...noteToYou('news-worker', 'Should the card keep its place?'), forYou: 'open' as const }
    expect(readyAnswers(note, placeOf(note, state('idle')))).toEqual(['Yes', 'No'])
  })
})
