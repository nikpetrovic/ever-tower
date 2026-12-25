import { expect, it } from 'vitest'
import { attachReactions, isReaction } from '../../src/shared/reactions.ts'
import { closing, reply } from '../items.ts'

it('takes only a few emoji alone for a reaction', () => {
  for (const text of ['😂', ' 👏🏽 ', '👨‍👩‍👧 ❤️', '😂😂😂']) expect(isReaction(text)).toBe(true)
  for (const text of ['', '😂 good one', '3', '#', 'ok', '😂😂😂😂😂😂']) expect(isReaction(text)).toBe(false)
})
it('moves a reaction to the message it belongs to', () => {
  const joke = reply('news-worker', 'A joke'), laugh = { ...closing('news-worker', '😂'), reactsTo: joke.id }
  expect(attachReactions([joke, laugh])).toEqual([{ ...joke, reactions: [{ personId: 'news-worker', emoji: '😂' }] }])
})
it('leaves it alone when the message is gone', () => {
  const laugh = { ...closing('news-worker', '😂'), reactsTo: 'gone' }
  expect(attachReactions([laugh])).toEqual([laugh])
})
