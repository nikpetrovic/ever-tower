import { describe, expect, it } from 'vitest'
import { labelsOf } from '../../src/shared/labels.ts'
import { closing, item, noteToYou, reply, update } from '../items.ts'

const note = (text: string, o = {}) => ({ ...item({ via: 'note', kind: 'within', delivery: null, text }), ...o })

describe('labelsOf', () => {
  it('marks what still waits for the user, and whether it is a question', () => {
    expect(labelsOf({ ...noteToYou('news-liaison', 'Pick a colour.'), forYou: 'open' })).toEqual(['forYou'])
    expect(labelsOf({ ...noteToYou('news-liaison', 'Blue or green?'), forYou: 'open' })).toEqual(['forYou', 'question'])
  })
  it('says why other messages to the user need nothing', () => {
    expect(labelsOf({ ...noteToYou('news-liaison', 'Blue or green?'), forYou: 'done' })).toEqual(['done'])
    expect(labelsOf({ ...noteToYou('news-liaison', 'Blue or green?'), forYou: 'replaced' })).toEqual(['replaced'])
  })
  it('says that the user has put a message aside', () => {
    expect(labelsOf({ ...noteToYou('news-liaison', 'Blue?'), forYou: 'done', aside: true })).toEqual(['aside'])
    expect(labelsOf({ ...closing('news-worker', 'Blue?'), forYou: 'done', aside: true })).toEqual(['aside'])
  })
  it('tells notes, information, finished notes and updates apart', () => {
    expect(labelsOf(note('Use the new rule.'))).toEqual(['note'])
    expect(labelsOf(note('Use the new rule.', { edited: true }))).toEqual(['editedNote'])
    expect(labelsOf(note('The rule is merged.', { isInfo: true }))).toEqual(['info'])
    expect(labelsOf(note('[done] Use the new rule.'))).toEqual(['done'])
    expect(labelsOf(update('admin-worker', 'Ready for the next step?'))).toEqual(['update'])
  })
  it('calls a message a question only when the text on the screen asks something', () => {
    expect(labelsOf(item({ text: 'May I merge it?' }))).toEqual(['question'])
    expect(labelsOf(item({ text: 'See https://example.com/?a=1 and `a?.b`.' }))).toEqual([])
    const long = `${'A long explanation. '.repeat(20)} Is that all right?`
    expect(labelsOf(item({ text: long, summary: 'Rain rule merged' }))).toEqual([])
    expect(labelsOf(item({ text: long, summary: 'Is the rain rule right?' }))).toEqual(['question'])
  })
  it('recognises a question that is cut off on the screen', () => {
    const question = `When a widget is switched off and on again, should the app keep ${'the settings and '.repeat(12)}its place? More details follow.`
    expect(labelsOf({ ...noteToYou('news-liaison', question), forYou: 'open' })).toEqual(['forYou', 'question'])
  })
  it('leaves the user\'s own messages alone', () => {
    expect(labelsOf(reply('news-liaison', 'Why?'))).toEqual([])
  })
})
