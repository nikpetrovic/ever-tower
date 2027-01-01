/** "mark" is a formatting sign such as ** or `. It stays in the text but isn't shown. */
export type TextStyle = 'code' | 'bold' | 'italic' | 'mark'
export interface TextPart {
  text: string
  style: TextStyle[]
  /** The web page a link leads to. */
  href?: string
  /** Says where a link leads. A "mark" where the words of the link are enough. */
  isTarget?: true
}
export interface Table { align: ('left' | 'center' | 'right' | null)[]; /** The parts of each cell. */ head: TextPart[][]; rows: TextPart[][][] }
export interface TextLine {
  kind: 'plain' | 'bullet' | 'number' | 'heading' | 'code' | 'table' | 'rule'
  /** Number of spaces before the line. */
  indent: number
  parts: TextPart[]
  /** Of a heading, from 1 for the largest. */
  level?: number
  isQuote?: true
  /** What the parts say, in cells. */
  table?: Table
}

const FENCE = /^\s*(`{3,}|~{3,})/
const QUOTE = /^ {0,3}(?:> ?)+/
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/
const LINE_START = /^([ \t]*)(?:([-*] +)|(\d+[.)] )|(#{1,6} +))?/
const TABLE_RULE = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/

const FILE_TYPES = 'tsx?|jsx?|mjs|cjs|jsonl?|md|css|html|ya?ml|sql|sh|py|dart|swift|kt|toml|lock|env|db'
const FOLDERS = 'src|docs|tests?|feature|fix|chore|repos|scripts|apps|packages|specs'
/** What may follow the last sign of italic text. */
const WORD_END = `(?=[.,;:!?)\\]"'”’…]*(?:\\s|$))`
/** Things that are code even without marks. Web addresses come first, so that no part of them is taken for a path. */
const TOKENS = new RegExp([
  /(?<ticks>`+)(?<quoted>[^`]+)\k<ticks>/,
  /\*\*(?<bold>(?=\S).+?)\*\*(?!\*)/,
  new RegExp(`(?<![\\w*/\\\\])\\*(?<stars>(?![\\s*])[^*\\n]*[^\\s*])\\*${WORD_END}`),
  new RegExp(`(?<![\\w/\\\\.@-])_(?<lines>(?![\\s_])[^_\\n]*[^\\s_])_${WORD_END}`),
  // The characters left out of addresses stand for covered secrets.
  /!?\[(?<label>[^[\]\n]+)\]\((?<target>(?:[^()\s\ue000-\uf8ff]|\([^()\s\ue000-\uf8ff]*\))+)\)/,
  /(?<url>https?:\/\/(?:\([^\s()<>`|]*\)|[^\s()<>`|])+?)(?=[.,;:!?'"”*_)\]}]*(?:[\s)<>`|]|$))/,
  /(?<path>(?<![\w/.@~-])(?:(?:~|\.{1,2})?\/[\w.@-][\w./@-]*|[\w.@-]+(?:\/[\w.@-]+){2,}\/?)(?<=[\w/]))/,
  new RegExp(`(?<known>(?<![\\w/.@~-])(?:(?:${FOLDERS})/[\\w./@-]*(?<=[\\w/])|(?:[\\w-]+[./])*[\\w-]+\\.(?:${FILE_TYPES})\\b))`),
  /(?<name>(?<![\w./-])(?:(?:[a-z]\w*\.)*[a-z]{2,}[A-Z][a-z]\w*(?:\(\))?|[A-Za-z0-9]+_\w+(?:\(\))?|[a-z]\w*\(\)|(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}(?!\w)))/,
].map((r) => r.source).join('|'), 'g')

const WEB_PAGE = /^https?:\/\/[^\ue000-\uf8ff]+$/i
const mark = (text: string): TextPart => ({ text, style: ['mark'] })

const addressOf = (text: string) => text.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/$/, '')
/** Whether an address begins with the one that the words name, and not only with its first letters. */
function leadsTo(target: string, words: string): boolean {
  const [real, named] = [addressOf(target), addressOf(words)]
  return real.startsWith(named) && /^(?:$|[/?#])/.test(real.slice(named.length))
}

/** The words of a link. Where it leads is shown too when that is no web page, or when the words name another address. */
function parseLink(whole: string, label: string, target: string, style: TextStyle[]): TextPart[] {
  const isPage = WEB_PAGE.test(target)
  const words = parseInline(label, style)
  // As the user reads them, without the signs for bold text or code.
  const seen = words.filter((p) => !p.style.includes('mark')).map((p) => p.text).join('')
  const namesAnother = /:\/\/|[\w-]\.[a-z]{2,}(?![\w-])/i.test(seen) && !leadsTo(target, seen)
  const isShown = (!isPage || namesAnother) && seen !== target
  return [
    mark(whole.slice(0, whole.indexOf('[') + 1)),
    ...words.map(({ href: _, ...p }): TextPart => (isPage && !p.style.includes('mark') ? { ...p, href: target } : p)),
    mark(']'),
    { text: `(${target})`, style: isShown ? style : ['mark'], isTarget: true },
  ]
}

function parseInline(text: string, style: TextStyle[] = []): TextPart[] {
  const parts: TextPart[] = []
  let done = 0
  for (const match of text.matchAll(TOKENS)) {
    const { ticks, quoted, bold, stars, lines, label, target, url } = match.groups!
    const italic = stars ?? lines
    parts.push({ text: text.slice(done, match.index), style })
    if (ticks && quoted) parts.push(mark(ticks), { text: quoted, style: [...style, 'code'] }, mark(ticks))
    else if (bold) parts.push(mark('**'), ...parseInline(bold, [...style, 'bold']), mark('**'))
    else if (italic) parts.push(mark(match[0][0]!), ...parseInline(italic, [...style, 'italic']), mark(match[0][0]!))
    else if (label && target) parts.push(...parseLink(match[0], label, target, style))
    else if (url) parts.push({ text: url, style, ...(WEB_PAGE.test(url) && { href: url }) })
    else parts.push({ text: match[0], style: [...style, 'code'] })
    done = match.index + match[0].length
  }
  return [...parts, { text: text.slice(done), style }].filter((p) => p.text !== '')
}

function parseLine(line: string): TextLine {
  const end = line.endsWith('\n') ? '\n' : ''
  const whole = line.slice(0, line.length - end.length)
  const last = end ? [mark(end)] : []
  const quote = QUOTE.exec(whole)?.[0] ?? ''
  const before = quote ? [mark(quote)] : []
  const isQuote = quote ? { isQuote: true as const } : {}
  const body = whole.slice(quote.length)
  if (RULE.test(body)) return { kind: 'rule', indent: 0, ...isQuote, parts: [...before, mark(body), ...last] }
  const [start, spaces = '', bullet, number, heading] = LINE_START.exec(body)!
  const hidden = [spaces, bullet ?? heading ?? ''].filter(Boolean).map(mark)
  const rest = body.slice(start.length)
  const isTable = rest.startsWith('|')
  return {
    kind: bullet ? 'bullet' : number ? 'number' : heading ? 'heading' : 'plain',
    indent: spaces.length,
    ...(heading && { level: heading.trim().length }),
    ...isQuote,
    parts: [
      ...before, ...hidden, ...(number ? [{ text: number, style: [] }] : []),
      ...(isTable ? [{ text: rest, style: ['code' as const] }] : parseInline(rest)),
      ...last,
    ],
  }
}

/** The cells of a line. A | inside code belongs to its cell when the line would have too many otherwise. */
function cellsOf(line: string, columns?: number): string[] {
  const inner = line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '')
  const plain = inner.split(/(?<!\\)\|/)
  const cells = columns === undefined || plain.length <= columns ? plain : inner.split(/(?<!\\)\|(?=(?:[^`]*`[^`]*`)*[^`]*$)/)
  return cells.map((c) => c.trim().replaceAll('\\|', '|').replace(/<br\s*\/?>/gi, '\n'))
}

/** The table that begins with this line, and how many lines it has. */
function tableAt(lines: string[], from: number): { table: Table; length: number } | null {
  const [head, rule] = [lines[from]!, lines[from + 1]]
  if (!head.includes('|') || !rule?.includes('|') || !TABLE_RULE.test(rule)) return null
  const marks = cellsOf(rule)
  const titles = cellsOf(head, marks.length)
  if (titles.length !== marks.length) return null
  const after = lines.slice(from + 2)
  const end = after.findIndex((l) => !l.includes('|'))
  const rows = end < 0 ? after : after.slice(0, end)
  const align = marks.map((m) => (/^:.*:$/.test(m) ? 'center' : m.endsWith(':') ? 'right' : m.startsWith(':') ? 'left' : null))
  return { table: { align, head: titles.map((c) => parseInline(c)), rows: rows.map((r) => cellsOf(r, marks.length).map((c) => parseInline(c))) }, length: rows.length + 2 }
}

/** The last line of a block of code: the same sign as its first, at least as long, and nothing else. */
function closeOf(lines: string[], from: number): number {
  const sign = FENCE.exec(lines[from]!)?.[1]
  if (!sign) return -1
  return lines.findIndex((l, j) => j > from && l.trim().length >= sign.length && l.trim() === sign[0]!.repeat(l.trim().length))
}

/** Splits a message into lines and styled parts. All parts together are always exactly the original text. */
export function parseRichText(text: string): TextLine[] {
  const lines = text.split(/(?<=\n)/)
  const result: TextLine[] = []
  for (let i = 0; i < lines.length; i++) {
    const close = closeOf(lines, i)
    const found = close < 0 ? tableAt(lines, i) : null
    if (found) {
      result.push({ kind: 'table', indent: 0, parts: [{ text: lines.slice(i, i + found.length).join(''), style: ['code'] }], table: found.table })
      i += found.length - 1
      continue
    }
    if (close < 0) {
      result.push(parseLine(lines[i]!))
      continue
    }
    const code = lines.slice(i + 1, close).join('')
    const parts: TextPart[] = [mark(lines[i]!), { text: code, style: ['code'] }, mark(lines[close]!)]
    result.push({ kind: 'code', indent: 0, parts: parts.filter((p) => p.text !== '') })
    i = close
  }
  return result
}

/** Where a table begins that this place is inside of. */
export function startOfTable(text: string, place: number): number | null {
  if (!text.includes('|')) return null
  let start = 0
  for (const { kind, parts } of parseRichText(text)) {
    const end = start + parts.reduce((sum, p) => sum + p.text.length, 0)
    if (kind === 'table' && start < place && place < end) return start
    start = end
  }
  return null
}
