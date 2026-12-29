import { describe, expect, it } from 'vitest'
import { firstShown, LIST_LENGTH } from '../../src/shared/window.ts'
import { item } from '../items.ts'

const many = (count: number) => Array.from({ length: count }, (_, i) => ({ ...item({ text: `m${i}` }), id: `m${i}`, at: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString() }))

describe('where a list starts', () => {
  it('shows a short list whole', () => {
    expect(firstShown([], null, () => false)).toBe(0)
    expect(firstShown(many(LIST_LENGTH), null, () => false)).toBe(0)
  })
  it('shows only the newest of a long list', () => {
    expect(firstShown(many(LIST_LENGTH + 1), null, () => false)).toBe(1)
    expect(firstShown(many(950), null, () => false)).toBe(850)
  })
  it('starts early enough for a message that has to be shown', () => {
    expect(firstShown(many(950), null, (i) => i.id === 'm40' || i.id === 'm700')).toBe(40)
    expect(firstShown(many(950), null, (i) => i.id === 'm949')).toBe(850)
  })
  it('keeps its start when new messages come', () => {
    const items = many(950)
    expect(firstShown(many(990), items[850]!, () => false)).toBe(850)
  })
  it('never shows less than the newest ones, also when old messages come late', () => {
    expect(firstShown(many(950), many(950)[947]!, () => false)).toBe(850)
    expect(firstShown(many(4), many(4)[1]!, () => false)).toBe(0)
  })
  it('keeps its place when the first message is gone', () => {
    const items = many(950)
    expect(firstShown(items.filter((i) => i.id !== 'm500'), items[500]!, () => false)).toBe(500)
    expect(firstShown(items.slice(0, 200), items[900]!, () => false)).toBe(100)
  })
})
