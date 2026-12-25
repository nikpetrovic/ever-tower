import { findSecrets } from './mask.ts'
import { asksOf, sentencesOf } from './asks.ts'
import type { Item } from './types.ts'

/** Texts up to this length are always shown whole. */
const SHORT_LENGTH = 160
/** How many questions of a closing reply are shown at once. */
const MOST_QUESTIONS = 3

/**
 * Moves a cut back until every secret before it is still recognised, and so hidden, in the text that is left.
 * Half a password, or one without its closing quote, would be shown.
 */
function safeEnd(text: string, wanted: number): number {
  const secrets = findSecrets(text)
  let end = wanted
  for (;;) {
    const left = findSecrets(text.slice(0, end))
    const exposed = secrets.find((s) => s.start < end && !left.some((l) => l.start <= s.start && l.end >= s.end))
    const before = text.slice(0, end)
    const isInCode = before.split('`').length % 2 === 0
    const next = exposed?.start ?? (isInCode ? before.lastIndexOf('`') : end)
    if (next === end) return end
    end = next
  }
}

/** Cuts between words, and never through a secret or after an opening code mark. */
export function shorten(text: string, length: number, wanted = text.length): string {
  if (text.length <= length && wanted >= text.length) return text
  const lastSpace = text.lastIndexOf(' ', length)
  const isTooLong = wanted > length
  const end = safeEnd(text, isTooLong ? (lastSpace > 0 ? lastSpace : length) : wanted)
  const short = text.slice(0, end).replace(/\s+/g, ' ').trim()
  return isTooLong || end < wanted ? `${short}…` : short
}

/** A note without the date at its start, when the day heading above it says the same. */
export function noteText({ via, text, at }: Item): string {
  const day = new Date(at)
  const date = [day.getFullYear(), day.getMonth() + 1, day.getDate()].map((n) => String(n).padStart(2, '0')).join('-')
  return via === 'note' && text.startsWith(`${date} `) ? text.slice(date.length).trimStart() : text
}

const withoutStart = (text: string) => text.replace(/^\[done[^\]]*\]\s*/i, '').replace(/^\d{4}-\d{2}-\d{2}\s*/, '')
const firstSentence = (text: string) => sentencesOf(text)[0] ?? ''

/** What a message is about: like `shortText`, but never cut, and the whole text when that is short. */
export const gist = (item: Item): string =>
  item.text.length <= SHORT_LENGTH ? noteText(item) : item.summary || firstSentence(withoutStart(item.text))

/** What a closing reply is about, and what it asks. A question that cuts through a secret is left out. */
function shortClosing(text: string): string {
  const secrets = findSecrets(text)
  const isSafe = (ask: string) => {
    const start = text.indexOf(ask)
    const end = start + ask.length
    return !secrets.some((s) => s.start < end && s.end > start && (s.start < start || s.end > end))
  }
  const first = firstSentence(text)
  const asks = asksOf(text).filter((a) => a !== first.trim() && isSafe(a)).slice(-MOST_QUESTIONS)
  return [shorten(text, SHORT_LENGTH, first.length).replace(/…$/, asks.length > 0 && first.length <= SHORT_LENGTH ? '' : '…'), ...asks.map((a) => shorten(a, SHORT_LENGTH))].join('\n\n')
}

/** One line to show instead of a long text: its author's own summary, or else its first sentence. Null when the whole text is short. */
export function shortText({ kind, text, summary }: Item): string | null {
  if (kind === 'update' || text.length <= SHORT_LENGTH) return null
  if (summary) return summary
  if (kind === 'closing') return shortClosing(text)
  const plain = withoutStart(text)
  return shorten(plain, SHORT_LENGTH, firstSentence(plain).length)
}
