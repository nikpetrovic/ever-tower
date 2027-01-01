import { describe, expect, it } from 'vitest'
import { parseRichText } from '../../src/shared/richText.ts'
import type { TextLine } from '../../src/shared/richText.ts'

const whole = (lines: TextLine[]) => lines.flatMap((l) => l.parts.map((p) => p.text)).join('')
const code = (text: string) => parseRichText(text).flatMap((l) => l.parts).filter((p) => p.style.includes('code')).map((p) => p.text)
const visible = (text: string) => parseRichText(text).map((l) => l.parts.filter((p) => !p.style.includes('mark')).map((p) => p.text).join(''))

describe('parseRichText', () => {
  it.each([
    'Plain.', 'Line 1\n  <b>bold</b>  end', '**Gaps:** a `b` **c `d` e**\n\n- one\n  - two\n1. three\n', '```ts\nconst a = 1\n\n```\nafter', '```\nnever closed', '## Title\n> q\n| a | b |',
    'odd ** marks ` here **', '| a | b |\n|---|:-:|\n| `x|y` | \\| |\n\nafter', 'x | y\n--- | ---\n1 | 2', '> *it* [a](https://x.dev/b) [c](d.md)\n> - _e_\n---\n', '````md\n```\na\n```\n````', '\n\n  \n', 'a\r\nb', 'https://x.dev/a_b/c.ts and src/a.ts.', '****', '``x`y``',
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
  const styled = (text: string, style: string) => parseRichText(text).flatMap((l) => l.parts).filter((p) => p.style.includes(style as never)).map((p) => p.text)
  const links = (text: string) => parseRichText(text).flatMap((l) => l.parts).filter((p) => p.href).map((p) => [p.text, p.href])
  const cells = (text: string) => parseRichText(text).flatMap((l) => (l.table ? [[l.table.head, ...l.table.rows].map((r) => r.map((c) => c.filter((p) => !p.style.includes('mark')).map((p) => p.text).join('')))] : []))

  it('recognises tables with their columns', () => {
    const text = 'Before\n| Point | State |\n|---|:-:|\n| `a.b` | **Ready** |\n| only one |\nAfter'
    const lines = parseRichText(text)
    expect(lines.map((l) => l.kind)).toEqual(['plain', 'table', 'plain'])
    expect(lines[1]!.table!.align).toEqual([null, 'center'])
    expect(cells(text)).toEqual([[['Point', 'State'], ['a.b', 'Ready'], ['only one']]])
    expect(cells('x | y\n--- | --:\n1 | 2')).toEqual([[['x', 'y'], ['1', '2']]])
  })
  it('keeps lines inside code and escaped lines in their cell', () => {
    expect(cells('| a | b |\n|---|---|\n| `x|y` | 1 \\| 2 |')).toEqual([[['a', 'b'], ['x|y', '1 | 2']]])
  })
  it('never drops a cell that is too much', () => {
    expect(cells('| a | b |\n|---|---|\n| 1 | 2 | 3 |')[0]![1]).toEqual(['1', '2', '3'])
  })
  it('takes lines with | for a table only below a matching head', () => {
    expect(cells('| a | b |\n| c | d |')).toEqual([])
    expect(cells('| a | b |\n|---|')).toEqual([])
    expect(cells('```\n| a |\n|---|\n```')).toEqual([])
  })
  it('knows the level of a heading, quotes and dividing lines', () => {
    expect(parseRichText('# A\n### B\n> q\n> - r\n---').map((l) => [l.kind, l.level, l.isQuote])).toEqual([
      ['heading', 1, undefined], ['heading', 3, undefined], ['plain', undefined, true], ['bullet', undefined, true], ['rule', undefined, undefined],
    ])
    expect(visible('> q\n> - r')).toEqual(['q', 'r'])
  })
  it('finds italic text, but not in names, sums or file patterns', () => {
    expect(styled('An *important* and _small_ (*one*). **Very *much* so**', 'italic')).toEqual(['important', 'small', 'one', 'much'])
    expect(styled('2 * 3 * 4, a_b_c, *.ts,*.js and src/*.ts tests/*.ts, _private and __init__', 'italic')).toEqual([])
  })
  it('makes links of web addresses, without the sign after them', () => {
    expect(links('See [the *docs*](https://x.dev/a), https://y.dev/b_(c)/d. (https://z.dev)')).toEqual([
      ['the ', 'https://x.dev/a'], ['docs', 'https://x.dev/a'], ['https://y.dev/b_(c)/d', 'https://y.dev/b_(c)/d'], ['https://z.dev', 'https://z.dev'],
    ])
    expect(visible('See [the docs](https://x.dev/a).')).toEqual(['See the docs.'])
  })
  it('shows where a link leads when that is no web page, or its words name another address', () => {
    expect(links('[plan](docs/plan.md) [x](javascript:alert)')).toEqual([])
    expect(visible('[plan](docs/plan.md)')).toEqual(['plan(docs/plan.md)'])
    expect(visible('[https://good.dev](https://bad.dev)')).toEqual(['https://good.dev(https://bad.dev)'])
    expect(links('[https://good.dev](https://bad.dev)')[0]).toEqual(['https://good.dev', 'https://bad.dev'])
  })
  it.each(['https://bad.dev/good.dev', 'https://good.dev.bad.dev/', 'https://good.dev@bad.dev'])('shows that good.dev really leads to %s', (target) => {
    expect(visible(`[good.dev](${target})`)).toEqual([`good.dev(${target})`])
  })
  it.each(['**good.dev**', '*good.dev*', '`good.dev`', 'good.dev login', 'Log in at good.dev, please', 'good**.dev**', 'https://good.dev now'])('shows where a link named %s leads', (words) => {
    expect(visible(`[${words}](https://bad.dev)`)[0]).toMatch(/\(https:\/\/bad\.dev\)$/)
  })
  it('doesn’t repeat an address that its words already name', () => {
    expect(visible('[Good.dev](https://www.good.dev/) and [**good.dev/a**](https://good.dev/a?b)')).toEqual(['Good.dev and good.dev/a'])
  })
  it('makes no link of an address with a covered secret', () => {
    expect(links('https://x.dev/?key=\ue000 and [a](https://x.dev/\ue001)')).toEqual([])
  })
  it('ends a block of code only with a sign as long as its first', () => {
    expect(parseRichText('````md\n```\na\n```\n````\nb').map((l) => l.kind)).toEqual(['code', 'plain'])
  })
})
