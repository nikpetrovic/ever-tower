import { describe, expect, it } from 'vitest'
import { findTag, insertTag, matchPeople, quoteOf, tagsEveryone, taggedPeople, unknownTag } from '../../src/shared/tags.ts'
import { testConfig } from '../config.ts'
import { noteToYou } from '../items.ts'

const { people } = testConfig
const ids = (list: { id: string }[]) => list.map((p) => p.id)

describe('tags', () => {
  it.each([
    ['@', 1, { start: 0, query: '' }],
    ['Hi @no', 6, { start: 3, query: 'no' }],
    ['Hi @nora l and more', 10, { start: 3, query: 'nora l' }],
    ['(@sa', 4, { start: 1, query: 'sa' }],
    ['one\n@a', 6, { start: 4, query: 'a' }],
    ['a@example.com', 13, null],
    ['Hi @no\nnext', 11, null],
    ['Hello', 5, null],
  ])('finds the tag being typed in %j at %i', (text, caret, tag) => {
    expect(findTag(text, caret)).toEqual(tag)
  })
  it('finds people by any part of their name, repo or role', () => {
    expect(ids(matchPeople(people, ''))).toHaveLength(4)
    expect(ids(matchPeople(people, 'NO'))).toEqual(['news-liaison'])
    expect(ids(matchPeople(people, 'nora l'))).toEqual(['news-liaison'])
    expect(ids(matchPeople(people, 'admin'))).toEqual(['admin-worker', 'admin-liaison'])
    expect(ids(matchPeople(people, 'liaison'))).toEqual(['admin-liaison', 'news-liaison'])
    expect(matchPeople(people, 'xyz')).toEqual([])
  })
  it('replaces what was typed with the whole name', () => {
    expect(insertTag('Hi @no and more', { start: 3, query: 'no' }, 'Nora L News')).toEqual({ text: 'Hi @Nora L News and more', caret: 15 })
    expect(insertTag('@', { start: 0, query: '' }, 'Nora L News')).toEqual({ text: '@Nora L News ', caret: 13 })
  })
  it('knows who is tagged, and forgets a tag that was changed', () => {
    expect(ids(taggedPeople('@Nora L News, ask @Sam W News.', people))).toEqual(['news-liaison', 'news-worker'])
    expect(taggedPeople('@Nora L Newsroom, @Sam W, me@Nora L News', people)).toEqual([])
  })
  it('knows when everyone is tagged', () => {
    expect(['@all hi', 'hi @All.', '(@all)'].map(tagsEveryone)).toEqual([true, true, true])
    expect(['@allen', 'a@all', 'all'].map(tagsEveryone)).toEqual([false, false, false])
  })
  it('finds a tag that is nobody', () => {
    expect(unknownTag('Hi @nroa, look', people)).toBe('@nroa')
    expect(unknownTag('Hi @Nora L News and @all, me@example.com', people)).toBeNull()
  })
  it('prefers the longer of two names that begin alike', () => {
    const alike = [{ ...people[0]!, name: 'Sam' }, { ...people[1]!, name: 'Sam W News' }]
    expect(ids(taggedPeople('@Sam W News hello', alike))).toEqual(['admin-liaison'])
  })
  it('quotes the beginning of a note in one line', () => {
    expect(quoteOf(noteToYou('news-liaison', 'Pick a\ncolour.'))).toBe('> Pick a colour.\n\n')
    expect(quoteOf(noteToYou('news-liaison', `Pick a colour. ${'Word '.repeat(60)}`))).toBe('> Pick a colour.\n\n')
  })
})
