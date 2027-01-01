import { expect, it } from 'vitest'
import { answerTo, lastTryFor } from '../../src/shared/answered.ts'
import { closing, item, reply } from '../items.ts'

const at = (m: number) => `2027-01-01T12:${String(m).padStart(2, '0')}:00.000Z`
const asked = closing('news-worker', 'Shall I merge it?', { id: 'q', at: at(10) })
const wrote = (m: number, o: Parameters<typeof reply>[2] = {}, to = 'news-worker') => ({ ...reply(to, 'Yes', o), at: at(m) })

it('finds the answer, and what was written to the same agent afterwards', () => {
  const [answer, later] = [wrote(11, { answers: 'q' }), wrote(12)]
  expect(answerTo([asked, answer], asked)).toBe(answer)
  expect(answerTo([asked, answer, later], asked)).toBe(later)
})
it('takes nothing else for an answer', () => {
  const others = [wrote(9), wrote(11, {}, 'admin-worker'), wrote(11, { answers: 'other' }), wrote(11, { audience: 'affected' }), item({ from: 'news-liaison', to: 'news-worker', at: at(11) })]
  expect(answerTo([asked, ...others], asked)).toBeUndefined()
})
it('doesn’t count one that wasn’t sent, but knows about it', () => {
  const failed = wrote(11, { answers: 'q', state: 'failed' })
  expect(answerTo([asked, failed], asked)).toBeUndefined()
  expect(lastTryFor([asked, failed], asked)).toBe(failed)
  expect(answerTo([asked, wrote(11, { answers: 'q', state: 'unknown' })], asked)).toBeUndefined()
})
