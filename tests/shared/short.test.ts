import { quoteOf } from '../../src/shared/tags.ts'
import { describe, expect, it } from 'vitest'
import { findSecrets } from '../../src/shared/mask.ts'
import { partsOf, shorten, shortText } from '../../src/shared/short.ts'
import { closing, item, noteToYou, update } from '../items.ts'

const long = `${'word '.repeat(60)}end.`

describe('your own long messages', () => {
  const mine = (text: string) => shortText({ ...item({ text }), kind: 'within', outgoing: { state: 'read' } } as never)
  const words = 'word '.repeat(150)
  it('keep their lines, lists and empty lines', () => {
    expect(mine(`First\n\n- one\n  - two\n\n${words}`)).toMatch(/^First\n\n- one\n {2}- two\n\nword .*word…$/)
  })
  it('end after 12 lines or 600 characters, between words', () => {
    expect(mine(Array.from({ length: 80 }, (_, i) => `Line number ${i + 1}`).join('\n'))!.split('\n')).toHaveLength(12)
    expect(mine(words)!.length).toBeLessThanOrEqual(601)
    expect(mine('x'.repeat(700))).toBe(`${'x'.repeat(600)}…`)
  })
  it('stay whole up to 600 characters, however many lines they have', () => {
    expect(mine('a\n'.repeat(40))).toBeNull()
  })
  it('close a block of code that is cut', () => {
    expect(mine(`\`\`\`\n${'const a = 1\n'.repeat(80)}\`\`\`\n`)).toMatch(/^```\n(const a = 1\n)+const a = 1…\n```$/)
  })
  it('never show a part of a secret, also in code', () => {
    const secret = `ghp_${'a1B2'.repeat(9)}`
    expect(mine(`\`\`\`\n${'x'.repeat(575)}\n${secret}\n\`\`\`\n${words}`)).not.toContain('ghp_')
  })
})

describe('partsOf', () => {
  const parts = (text: string) => partsOf(closing('news-worker', text))
  it('never cuts through a table', () => {
    const row = `| one | ${'word '.repeat(12)}|\n`
    const table = `| a | b |\n|---|---|\n${row.repeat(6)}`
    expect(parts(`The server is ready. I checked it.\n\n${table}\nThat is all.`)).toMatchObject({ start: 'The server is ready. I checked it.…', end: 'That is all.', hasMore: true })
  })
  it('puts the questions below how the message starts', () => {
    expect(parts(`**The map is built.** ${long}\n\n- Keep the border? I would.\n\nShould I merge it?`)).toEqual({
      start: expect.stringMatching(/^\*\*The map is built\.\*\* word .*word…$/), end: 'Keep the border?\n\nShould I merge it?', hasMore: true })
  })
  it('puts the last paragraph there when nothing is asked', () => {
    expect(parts(`Built.\n\n- one\n- two\n\n${long}\n\nNext comes the map.`)).toEqual({ start: expect.stringMatching(/^Built\.\n\n- one\n- two\n\nword/), end: 'Next comes the map.', hasMore: true })
  })
  it('hides nothing, and says so, when both parts are the whole message', () => {
    const start = 'word '.repeat(35).trim()
    expect(parts(`${start}.\n\n- **Shall I go on?**`)).toEqual({ start: `${start}.`, end: expect.stringContaining('Shall I go on?'), hasMore: false })
  })
  it('leaves other messages in one piece', () => {
    expect(parts('Done. Shall I go on?')).toBeNull()
    expect(parts(long)).toBeNull()
    expect(parts(`Look:\n\n\`\`\`\n${long}\n\nlast\n\`\`\``)).toBeNull()
    expect(partsOf(noteToYou('news-liaison', `${long}\n\nShall I?`))).toBeNull()
  })
  it('never cuts into a block of code or a secret', () => {
    const secret = `ghp_${'a1B2'.repeat(9)}`
    const { start } = parts(`Run this:\n\n\`\`\`\n${'npm test\n'.repeat(60)}\`\`\`\n\nShall I?`)!
    expect(start).toBe('Run this:…')
    expect(JSON.stringify(parts(`${'x '.repeat(110)}${secret} ${long}\n\nShall I?`))).not.toContain('ghp_')
    for (const split of ['password:\n\ndefghi12345', '-----BEGIN PRIVATE KEY-----\nabc\n\ndefghi\n-----END PRIVATE KEY-----']) {
      expect(JSON.stringify(parts(`${long}\n\n${split}`))).not.toContain('defghi')
    }
  })
})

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
  it('leaves a text within the limit exactly as it is', () => {
    expect(shorten('One ` mark  only', 80)).toBe('One ` mark  only')
  })
  it.each([
    ['a sentence end inside a web password', `See postgres://u:abcd1234!Efgh5678@host/db ${long}`, 'abcd1234'],
    ['a sentence end inside a quoted password', `Use password: "abc 12345. Next 678" ${long}`, '12345'],
    ['the length limit inside a quoted password', `${'x'.repeat(130)} password: "abc1234567 def 890 ghi" ${long}`, 'abc1234567'],
    ['the length limit just before the closing quote', `${'x'.repeat(137)} password: "ab 1234567" ${long}`, '1234567'],
    ['a code mark inside a password', `${'x'.repeat(120)} password: "ab12345 \`cd 678 efghi jkl mno pqr" ${long}`, 'ab12345'],
  ])('leaves no readable part of a secret: %s', (_, text, part) => {
    const short = shortText(noteToYou('news-liaison', text))!
    const visible = findSecrets(short).toReversed().reduce((t, r) => t.slice(0, r.start) + t.slice(r.end), short)
    expect(findSecrets(text).length).toBeGreaterThan(0)
    expect(visible).not.toContain(part)
  })
})

describe('the short form of a closing reply', () => {
  const long = 'Some more words about the work that was done today. '.repeat(5)
  it('is what it is about and what it asks', () => {
    expect(shortText(closing('news-worker', `**The map is built.** ${long}\n\n- Keep the border? I would.\n\nShould I merge it?`))).toBe('**The map is built.**\n\nKeep the border?\n\nShould I merge it?')
  })
  it('never shows a part of a password', () => {
    const short = shortText(closing('news-worker', `Built it. ${long}\n\nIs password="abc? defghi12345" right?`))!
    expect(short).not.toContain('abc?')
  })
  it.each([
    ['cut in two by a question mark', 'Is password="abc? defghi12345" right?', ['abc?', 'defghi12345']],
    ['with its name on the line before', 'Is this the right password:\nhunter2secret99, or not?', ['hunter2secret99']],
    ['that is also in a safe place', 'Keep "abc?\n\npassword="abc? defghi12345"', ['defghi12345']],
  ])('never shows a password %s, in the short form or in a quote', (_, end, parts) => {
    const reply = closing('news-worker', `Built it. ${long}\n\n${end}`)
    for (const shown of [shortText(reply)!, quoteOf(reply)]) {
      const covered = findSecrets(shown).reduceRight((t, s) => t.slice(0, s.start) + t.slice(s.end), shown)
      for (const part of parts) expect(covered).not.toContain(part)
    }
  })
})
