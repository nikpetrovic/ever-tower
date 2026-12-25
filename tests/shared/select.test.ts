import { describe, expect, it } from 'vitest'
import { selectItems } from '../../src/shared/select.ts'
import type { Conversation, Item } from '../../src/shared/types.ts'
import { item, noteToYou, reply, update } from '../items.ts'

const all: Conversation = { id: 'e', name: 'E', members: 'all', updates: 'with' }
const of = (updates: Conversation['updates'], ...members: string[]): Conversation => ({ id: 'team-c', name: 'C', members, updates })
const every = { kinds: new Set<Item['kind']>(['cross', 'within', 'update']), onlyFrom: null }

describe('selectItems', () => {
  it('needs both sender and recipient in the conversation', () => {
    const a = item(), b = item({ to: 'news-worker' })
    expect(selectItems([a, b], of('none', 'admin-liaison', 'news-liaison'), every)).toEqual([a])
    expect(selectItems([a, b], all, every)).toEqual([a, b])
  })
  it('shows only what was said there in a conversation the user created', () => {
    const chat: Conversation = { id: 'c1', name: 'C', members: ['admin-liaison', 'news-liaison'], updates: 'none' }
    const there = reply('news-liaison'), other = reply('news-liaison')
    const inside = { ...there, chat: 'c1' }
    expect(selectItems([item(), inside, other, { ...other, chat: 'c2' }], chat, every)).toEqual([inside])
  })
  it('follows the updates setting', () => {
    const m = item({ from: 'admin-worker', to: 'news-worker' }), u = update('admin-worker', 'Built')
    const select = (s: Conversation['updates']) => selectItems([m, u, update('other', 'x')], of(s, 'admin-worker', 'news-worker'), every)
    expect(select('none')).toEqual([m])
    expect(select('with')).toEqual([m, u])
    expect(select('only')).toEqual([u])
  })
  it('shows a note to you wherever its author is a member, but not among updates only', () => {
    const n = noteToYou('admin-liaison')
    expect(selectItems([n], of('none', 'admin-liaison', 'news-liaison'), every)).toEqual([n])
    expect(selectItems([n], of('none', 'admin-worker', 'news-liaison'), every)).toEqual([])
    expect(selectItems([n], of('only', 'admin-liaison', 'news-liaison'), every)).toEqual([])
  })
  it('shows your own message wherever its receiver is a member', () => {
    const mine = reply('admin-liaison')
    expect(selectItems([mine], all, every)).toEqual([mine])
    expect(selectItems([mine], of('none', 'admin-liaison', 'news-liaison'), every)).toEqual([mine])
    expect(selectItems([mine], of('none', 'admin-worker', 'news-liaison'), every)).toEqual([])
  })
  it('shows outside messages only in Everything', () => {
    const o = item({ from: { type: 'outside', name: 'Tower' } })
    expect(selectItems([o], all, every)).toEqual([o])
    expect(selectItems([o], of('with', 'admin-liaison', 'news-liaison'), every)).toEqual([])
  })
  it('applies kind and person filters together, in order of time', () => {
    const late = item({ at: '2026-01-02T12:00:00.000Z' }), early = item({ at: '2026-01-02T09:00:00.000Z' })
    const others = [item({ from: 'news-liaison', to: 'admin-liaison' }), item({ kind: 'within' })]
    expect(selectItems([late, ...others, early], all, { kinds: new Set(['cross']), onlyFrom: 'admin-liaison' })).toEqual([early, late])
  })
})
