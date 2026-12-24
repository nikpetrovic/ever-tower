export interface InboxNote {
  section: 'user' | 'worker' | 'info'
  text: string
  date: string | null
  edited: boolean
}

const SECTIONS: Record<string, InboxNote['section']> = {
  'needs the user': 'user',
  'needs the working agent': 'worker',
  'for information': 'info',
}
/** How much of a bullet's start must stay the same for a change to count as an edit. */
const SAME_START = 40

interface Block { section: InboxNote['section']; lines: string[] }

/** Cuts the file at its headings. A heading inside a code block is only text, unless it is one of the known sections. */
function splitSections(markdown: string): Block[] {
  const blocks: Block[] = [{ section: 'info', lines: [] }]
  let level = 0
  let inCode = false
  for (const line of markdown.split('\n')) {
    const heading = /^(#+)\s+(.*)$/.exec(line)
    const known = heading ? SECTIONS[heading[2]!.trim().toLowerCase()] : undefined
    if (heading && (known || !inCode)) {
      const depth = heading[1]!.length
      // A smaller heading stays in its section. An unknown one counts as information, so that no note is lost.
      const isInside = !known && level > 0 && depth > level
      blocks.push({ section: isInside ? blocks.at(-1)!.section : known ?? 'info', lines: [] })
      if (!isInside) level = depth
      inCode = false
      continue
    }
    if (/^\s*(```|~~~)/.test(line)) inCode = !inCode
    // Marks code lines, so that a "- " in them doesn't start a new note.
    blocks.at(-1)!.lines.push(inCode && /^[-*]\s/.test(line) ? `\0${line}` : line)
  }
  return blocks
}

export function parseInbox(markdown: string): InboxNote[] {
  return splitSections(markdown).flatMap(({ section, lines }) =>
    // Top-level bullets are notes; indented lines stay with their bullet.
    `\n${lines.join('\n')}`.split(/\n[-*]\s+/).slice(1).map((bullet) => {
      const text = bullet.replaceAll('\0', '').trimEnd()
      return { section, text, date: /\d{4}-\d{2}-\d{2}/.exec(withoutMark(text).slice(0, 12))?.[0] ?? null, edited: false }
    }))
}

const withoutMark = (text: string) => text.replace(/^\[done[^\]]*\]\s*/i, '')
/** Marked as finished, at the start or anywhere later as DONE. */
export const isDone = (text: string): boolean => /^\[done\b/i.test(text) || /\bDONE\b/.test(text)

/** The beginning of a note, which stays the same when it is edited. */
export const start = (text: string): string => withoutMark(text).replace(/^\d{4}-\d{2}-\d{2}\s*/, '').slice(0, SAME_START)

/** Bullets that are new or changed since `before`, whatever section they are in. */
export function compareInbox(before: string | null, after: string): InboxNote[] {
  const old = before === null ? [] : parseInbox(before)
  const current = parseInbox(after)
  const oldTexts = new Set(old.map((n) => n.text))
  const currentTexts = new Set(current.map((n) => n.text))
  const goneStarts = new Set(old.filter((n) => !currentTexts.has(n.text)).map((n) => start(n.text)))
  return current
    .filter((n) => !oldTexts.has(n.text))
    .map((n) => ({ ...n, edited: goneStarts.has(start(n.text)) }))
}
