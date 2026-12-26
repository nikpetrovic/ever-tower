import { expect, it } from 'vitest'
import { changedLines } from '../../src/shared/diff.ts'

it('names only the lines that changed, in their place', () => {
  expect(changedLines('a\nb\nc', 'a\nx\nc\nd')).toEqual([{ added: false, text: 'b' }, { added: true, text: 'x' }, { added: true, text: 'd' }])
  expect(changedLines('a\nb', 'b\na')).toHaveLength(2)
  expect(changedLines('a', 'a')).toEqual([])
  expect(changedLines('', 'a')).toEqual([{ added: true, text: 'a' }])
})
it('shows very long texts whole instead of comparing them', () => {
  const long = Array.from({ length: 3000 }, (_, i) => `line ${i}`).join('\n')
  expect(changedLines(long, `${long}\nmore`)).toHaveLength(6001)
})
