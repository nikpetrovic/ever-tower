// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Item } from '../../src/shared/types.ts'
import { MessageList } from '../../src/web/MessageList.tsx'
import { closing, reply } from '../items.ts'

const all = (e: HTMLElement) => [...e.closest('[role="log"]')?.querySelectorAll('[data-id]') ?? []]
/** Every message is 100 high, and 200 fit in the list. */
beforeEach(() => {
  const fake = (name: string, get: (this: HTMLElement) => number) => vi.spyOn(HTMLElement.prototype, name as 'offsetTop', 'get').mockImplementation(get)
  fake('offsetTop', function () { return all(this).indexOf(this) * 100 })
  fake('offsetHeight', function () { return this.dataset.id ? 100 : 0 })
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(200)
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(function (this: Element) { return all(this as HTMLElement).length * 100 })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

const at = (n: number) => new Date(Date.UTC(2026, 0, 3, 8, n)).toISOString()
const theirs = (n: number): Item => ({ ...closing('news-worker', `Text ${n}`), id: `n${n}`, at: at(n) })
const mine = (n: number): Item => ({ ...reply('news-worker', 'Mine'), id: `m${n}`, at: at(n) })
const open = (n: number): Item => ({ ...theirs(n), forYou: 'open' })
const list = (items: Item[], endAfterSending = true) => <MessageList items={items} render={(i) => i.text} waitsFor={(i) => i.forYou === 'open'} endAfterSending={endAfterSending} />
const log = () => screen.getByRole('log')
const scrollTo = (top: number) => { fireEvent.wheel(log()); log().scrollTop = top; fireEvent.scroll(log()) }

it('a conversation goes to what you have sent, also from an open question or from further up', () => {
  const items = [open(0), theirs(1), theirs(2), theirs(3)]
  const { rerender } = render(list(items))
  expect(log().scrollTop).toBe(0)
  rerender(list([...items, mine(4)]))
  expect(log().scrollTop).toBe(500)
  scrollTo(100)
  rerender(list([...items, mine(4), mine(5)]))
  expect(log().scrollTop).toBe(600)
})
it('what agents write still doesn’t pull you away from an open question', () => {
  const items = [open(0), theirs(1), theirs(2), theirs(3)]
  const { rerender } = render(list(items))
  rerender(list([...items, theirs(4)]))
  expect(log().scrollTop).toBe(0)
})
it('the panel stays at an open question, as before', () => {
  const items = [open(0), theirs(1), theirs(2), theirs(3)]
  const { rerender } = render(list(items, false))
  rerender(list([...items, mine(4)], false))
  expect(log().scrollTop).toBe(0)
})
