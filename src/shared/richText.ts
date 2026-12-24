/** "mark" is a formatting sign such as ** or `. It stays in the text but isn't shown. */
export type TextStyle = 'code' | 'bold' | 'mark'
export interface TextPart { text: string; style: TextStyle[] }
export interface TextLine {
  kind: 'plain' | 'bullet' | 'number' | 'heading' | 'code'
  /** Number of spaces before the line. */
  indent: number
  parts: TextPart[]
}

const FENCE = /^\s*(?:```|~~~)/
const FENCE_END = /^\s*(?:```|~~~)\s*$/
const LINE_START = /^([ \t]*)(?:([-*] +)|(\d+[.)] )|(#{1,6} +))?/

const FILE_TYPES = 'tsx?|jsx?|mjs|cjs|jsonl?|md|css|html|ya?ml|sql|sh|py|dart|swift|kt|toml|lock|env|db'
const FOLDERS = 'src|docs|tests?|feature|fix|chore|repos|scripts|apps|packages|specs'
/** Things that are code even without marks. Web addresses come first, so that no part of them is taken for a path. */
const TOKENS = new RegExp([
  /(?<ticks>`+)(?<quoted>[^`]+)\k<ticks>/,
  /\*\*(?<bold>(?=\S).+?)\*\*/,
  /(?<url>https?:\/\/\S+)/,
  /(?<path>(?<![\w/.@~-])(?:(?:~|\.{1,2})?\/[\w.@-][\w./@-]*|[\w.@-]+(?:\/[\w.@-]+){2,}\/?)(?<=[\w/]))/,
  new RegExp(`(?<known>(?<![\\w/.@~-])(?:(?:${FOLDERS})/[\\w./@-]*(?<=[\\w/])|(?:[\\w-]+[./])*[\\w-]+\\.(?:${FILE_TYPES})\\b))`),
  /(?<name>(?<![\w./-])(?:(?:[a-z]\w*\.)*[a-z]{2,}[A-Z][a-z]\w*(?:\(\))?|[A-Za-z0-9]+_\w+(?:\(\))?|[a-z]\w*\(\)|(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}(?!\w)))/,
].map((r) => r.source).join('|'), 'g')

function parseInline(text: string, style: TextStyle[] = []): TextPart[] {
  const mark = (t: string): TextPart => ({ text: t, style: ['mark'] })
  const parts: TextPart[] = []
  let done = 0
  for (const match of text.matchAll(TOKENS)) {
    const { ticks, quoted, bold, url } = match.groups!
    parts.push({ text: text.slice(done, match.index), style })
    if (ticks && quoted) parts.push(mark(ticks), { text: quoted, style: [...style, 'code'] }, mark(ticks))
    else if (bold) parts.push(mark('**'), ...parseInline(bold, [...style, 'bold']), mark('**'))
    else parts.push({ text: match[0], style: url ? style : [...style, 'code'] })
    done = match.index + match[0].length
  }
  return [...parts, { text: text.slice(done), style }].filter((p) => p.text !== '')
}

function parseLine(line: string): TextLine {
  const end = line.endsWith('\n') ? '\n' : ''
  const body = line.slice(0, line.length - end.length)
  const [start, spaces = '', bullet, number, heading] = LINE_START.exec(body)!
  const hidden = [spaces, bullet ?? heading ?? ''].filter(Boolean).map((text): TextPart => ({ text, style: ['mark'] }))
  const rest = body.slice(start.length)
  const isTable = rest.startsWith('|')
  return {
    kind: bullet ? 'bullet' : number ? 'number' : heading ? 'heading' : 'plain',
    indent: spaces.length,
    parts: [
      ...hidden, ...(number ? [{ text: number, style: [] }] : []),
      ...(isTable ? [{ text: rest, style: ['code' as const] }] : parseInline(rest)),
      ...(end ? [{ text: end, style: ['mark' as const] }] : []),
    ],
  }
}

/** Splits a message into lines and styled parts. All parts together are always exactly the original text. */
export function parseRichText(text: string): TextLine[] {
  const lines = text.split(/(?<=\n)/)
  const result: TextLine[] = []
  for (let i = 0; i < lines.length; i++) {
    const close = FENCE.test(lines[i]!) ? lines.findIndex((l, j) => j > i && FENCE_END.test(l)) : -1
    if (close < 0) {
      result.push(parseLine(lines[i]!))
      continue
    }
    const code = lines.slice(i + 1, close).join('')
    const parts: TextPart[] = [{ text: lines[i]!, style: ['mark'] }, { text: code, style: ['code'] }, { text: lines[close]!, style: ['mark'] }]
    result.push({ kind: 'code', indent: 0, parts: parts.filter((p) => p.text !== '') })
    i = close
  }
  return result
}
