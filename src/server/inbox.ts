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

export function parseInbox(markdown: string): InboxNote[] {
  // Split into sections, then into top-level bullets; indented lines stay with their bullet.
  return markdown.split(/^#+\s+/m).slice(1).flatMap((part) => {
    const [heading = '', ...rest] = part.split('\n')
    const section = SECTIONS[heading.trim().toLowerCase()]
    if (!section) return []
    return `\n${rest.join('\n')}`.split(/\n[-*]\s+/).slice(1).map((bullet) => {
      const text = bullet.trimEnd()
      return { section, text, date: /\d{4}-\d{2}-\d{2}/.exec(withoutMark(text).slice(0, 12))?.[0] ?? null, edited: false }
    })
  })
}

const withoutMark = (text: string) => text.replace(/^\[done[^\]]*\]\s*/i, '')
const start = (text: string) => withoutMark(text).replace(/^\d{4}-\d{2}-\d{2}\s*/, '').slice(0, SAME_START)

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
