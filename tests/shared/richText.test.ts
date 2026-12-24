import { describe, expect, it } from 'vitest'
import { parseRichText } from '../../src/shared/richText.ts'
import type { TextLine } from '../../src/shared/richText.ts'

const whole = (lines: TextLine[]) => lines.flatMap((l) => l.parts.map((p) => p.text)).join('')
const code = (text: string) => parseRichText(text).flatMap((l) => l.parts).filter((p) => p.style.includes('code')).map((p) => p.text)
const visible = (text: string) => parseRichText(text).map((l) => l.parts.filter((p) => !p.style.includes('mark')).map((p) => p.text).join(''))

describe('parseRichText', () => {
  it.each([
    'Plain.', 'Line 1\n  <b>bold</b>  end', '**Gaps:** a `b` **c `d` e**\n\n- one\n  - two\n1. three\n', '```ts\nconst a = 1\n\n```\nafter', '```\nnever closed', '## Title\n> q\n| a | b |',
    'odd ** marks ` here **', '\n\n  \n', 'a\r\nb', 'https://x.dev/a_b/c.ts and src/a.ts.', '****', '``x`y``',
  ])('never loses or changes a character: %j', (text) => {
    expect(whole(parseRichText(text))).toBe(text)
  })
  it('hides the marks of code and bold text', () => {
    expect(visible('**Gaps:** use `npm test` now')).toEqual(['Gaps: use npm test now'])
    expect(code('**Gaps:** use `npm test` now')).toEqual(['npm test'])
  })
  it('finds paths, file names, commits and names from code without marks', () => {
    expect(code('See docs/dev/plan/025-x.md, README.md and ~/.claude/settings.json.')).toEqual(['docs/dev/plan/025-x.md', 'README.md', '~/.claude/settings.json'])
    expect(code('precipChancePct and precip_amount are optional since a0a19f8 on fix/rain-amount')).toEqual(['precipChancePct', 'precip_amount', 'a0a19f8', 'fix/rain-amount'])
  })
  it('finds a field of an object', () => {
    expect(code('as long as meta.fetchedAt is sent')).toEqual(['meta.fetchedAt'])
  })
  it('leaves normal words alone', () => {
    expect(code('EverNews on iPhone and macOS, yes/no, 24/7, 1-hour/6-hour, e.g. 10.30, spec 025, option A. https://github.com/a/b/pull/20')).toEqual([])
  })
  it('recognises lists, headings and code blocks', () => {
    const lines = parseRichText('## Title\n- one\n  - two\n1. three\n```\n- code\n```')
    expect(lines.map((l) => [l.kind, l.indent])).toEqual([['heading', 0], ['bullet', 0], ['bullet', 2], ['number', 0], ['code', 0]])
    expect(visible('## Title\n- one')).toEqual(['Title', 'one'])
  })
})
