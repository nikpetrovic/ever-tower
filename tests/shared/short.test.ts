import { describe, expect, it } from 'vitest'
import { shortText } from '../../src/shared/short.ts'
import { item, noteToYou, update } from '../items.ts'

const long = `${'word '.repeat(60)}end.`

describe('shortText', () => {
  it('uses the summary its author wrote for a long message', () => {
    expect(shortText(item({ text: long, summary: 'Rain rule' }))).toBe('Rain rule')
  })
  it('gives nothing when the text is short enough to show whole', () => {
    expect(shortText(item({ text: 'All good.', summary: 'Fine' }))).toBeNull()
    expect(shortText(update('news-worker', long))).toBeNull()
  })
  it('uses the first sentence of a long note, without its date and mark', () => {
    expect(shortText(noteToYou('news-liaison', `[done 2026-01-03] 2026-01-02 Spec 025: which colour? ${long}`))).toBe('Spec 025: which colour?')
  })
  it('cuts a very long first sentence between words, and closes no code mark halfway', () => {
    const short = shortText(noteToYou('news-liaison', `Use \`${'abc '.repeat(80)}\` now`))!
    expect(short.length).toBeLessThanOrEqual(161)
    expect(short.endsWith('…')).toBe(true)
    expect(short).not.toContain('`')
  })
  it('never cuts through a secret', () => {
    const secret = `ghp_${'a1B2'.repeat(9)}`
    expect(shortText(noteToYou('news-liaison', `${'x'.repeat(100)} ${'y'.repeat(30)} ${secret} ${long}`))).not.toContain('ghp_')
  })
})
