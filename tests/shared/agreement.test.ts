import { describe, expect, it } from 'vitest'
import { agreementIn } from '../../src/shared/agreement.ts'

describe('what was agreed', () => {
  it('reads topic and assignment', () => {
    expect(agreementIn('Here it is:\n\nTopic: Weather API\nAssignment:\nGoal: find one.\n\nNot part of it: code.')).toEqual({ topic: 'Weather API', text: 'Goal: find one.\n\nNot part of it: code.' })
  })
  it('reads bold headings and text on the same line', () => {
    expect(agreementIn('**Topic:** Weather\n\n**Assignment:** Find one.')).toEqual({ topic: 'Weather', text: 'Find one.' })
  })
  it('is null for anything else', () => {
    expect(agreementIn('Which topic: weather or stocks?')).toBeNull()
    expect(agreementIn('Topic: Weather')).toBeNull()
  })
  it('keeps to the longest texts that can be saved', () => {
    const { topic, text } = agreementIn(`Topic: ${'t'.repeat(90)}\nAssignment: ${'x'.repeat(5000)}`)!
    expect([topic.length, text.length]).toEqual([60, 4000])
  })
})
