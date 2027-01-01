import { findSecrets } from './mask.ts'
import { asksOf, sentencesOf } from './asks.ts'
import { startOfTable } from './richText.ts'
import { INTRODUCE } from './letter.ts'
import type { Item } from './types.ts'

/** Texts up to this length are always shown whole. */
const SHORT_LENGTH = 160
/** The user's own words are cut only when they are much longer. */
const OWN_LENGTH = 600
/** Their short form has at most this many lines. */
const OWN_LINES = 12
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

/** The start of a text, with its lines as they were typed. */
function shortenLines(text: string, length: number): string {
  const lines = text.split('\n').slice(0, OWN_LINES).join('\n').length
  const lastSpace = text.slice(0, length + 1).search(/\s\S*$/)
  // The signs around a block of code aren't the marks of code within a line.
  const end = safeEnd(text.replaceAll('```', '   '), lines <= length ? lines : lastSpace > 0 ? lastSpace : length)
  const start = text.slice(0, end).trimEnd()
  const isInBlock = start.split('\n').filter((l) => /^\s*```/.test(l)).length % 2 === 1
  return `${start}…${isInBlock ? '\n```' : ''}`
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

/** Whether every secret in a part of the text is still recognised, and so hidden, when the part stands alone. */
function isSafeAlone(part: string, text: string): boolean {
  const alone = findSecrets(part)
  const before = text.split(part).slice(0, -1)
  const places = before.map((_, i) => before.slice(0, i + 1).join(part).length)
  return places.length > 0 && places.every((start) => findSecrets(text)
    .filter((s) => s.start < start + part.length && s.end > start)
    .every((s) => alone.some((a) => a.start + start <= s.start && a.end + start >= s.end)))
}

/** The questions of a closing reply, without those that would show a part of a secret. */
export const safeAsksOf = (text: string): string[] => asksOf(text).filter((ask) => isSafeAlone(ask, text))

/** What a closing reply is about, and what it asks. */
function shortClosing(text: string): string {
  const first = firstSentence(text)
  const asks = safeAsksOf(text).filter((a) => a !== first.trim()).slice(-MOST_QUESTIONS)
  return [shorten(text, SHORT_LENGTH, first.length).replace(/…$/, asks.length > 0 && first.length <= SHORT_LENGTH ? '' : '…'), ...asks.map((a) => shorten(a, SHORT_LENGTH))].join('\n\n')
}

export interface Parts { start: string; end: string; /** Whether the message says more than both. */ hasMore: boolean }

/** Up to here the start of a closing reply is shown above its end. */
const START_LENGTH = 240
const END_LENGTH = 320
/** What is left of a list or of bold text when it is cut right before its words. */
const LOOSE_MARKS = /(?:\n\s*(?:[-*•]|\d+[.)]|#{1,6}))?\s*(?:\*\*)?\s*$/
const words = (text: string) => text.replace(/[\s*•#-]+/g, ' ').trim()

/** The last paragraph, unless it belongs to a block of code or would show a part of a secret. */
function lastWords(text: string): string | null {
  const last = text.trimEnd().split(/\n\s*\n/).at(-1)!.trim()
  const isCode = text.slice(0, text.lastIndexOf(last)).split('```').length % 2 === 0 || last.includes('```')
  return isCode || !isSafeAlone(last, text) ? null : last
}

/** A long closing reply in two parts: how it starts, and what it asks, or else how it ends. Null when it is better shown as one. */
export function partsOf(item: Item): Parts | null {
  const { kind, text, summary } = item
  if (kind !== 'closing' || summary || shortText(item) === null) return null
  const first = firstSentence(text)
  const asks = safeAsksOf(text).filter((a) => a !== first.trim()).slice(-MOST_QUESTIONS)
  const last = asks.length > 0 ? null : lastWords(text)
  const from = asks.length > 0 ? text.indexOf(asks[0]!) : last === null ? -1 : text.lastIndexOf(last)
  if (from <= 0) return null
  const wanted = first.length <= SHORT_LENGTH ? Math.max(first.length, START_LENGTH) : START_LENGTH
  const lastSpace = text.slice(0, wanted + 1).search(/\s\S*$/)
  const safe = safeEnd(text.replaceAll('```', '   '), from <= wanted ? from : lastSpace > 0 ? lastSpace : wanted)
  const cut = startOfTable(text, safe) ?? safe
  const isInBlock = text.slice(0, cut).split('```').length % 2 === 0
  const start = text.slice(0, isInBlock ? text.lastIndexOf('```', cut) : cut).replace(LOOSE_MARKS, '')
  if (!start.trim()) return null
  const end = asks.length > 0 ? asks.map((a) => shorten(a, SHORT_LENGTH)).join('\n\n') : last!.length <= END_LENGTH ? last! : shortenLines(last!, END_LENGTH)
  const hasMore = words(`${start} ${end}`) !== words(text)
  return { start: start.length < text.slice(0, from).replace(LOOSE_MARKS, '').length ? `${start}…` : start, end, hasMore }
}

/** A message of the user without the quoted question at its start. */
export const ownWords = (text: string): string => text.replace(/^(?:>[^\n]*\n)+\s*/, '')

/** One line to show instead of a long text: its author's own summary, or else its first sentence. Null when the whole text is short. */
export function shortText({ id, kind, text, summary, outgoing }: Item): string | null {
  if (kind === 'update' || text.length <= SHORT_LENGTH) return null
  // EverTower has written it, so what it is about is enough.
  if (outgoing && id.startsWith(INTRODUCE)) return `${/Please introduce the work to .+?(?= in your reply)/.exec(text)?.[0] ?? 'Please introduce the work'}…`
  if (outgoing) return ownWords(text).length <= OWN_LENGTH ? null : shortenLines(ownWords(text), OWN_LENGTH)
  if (summary) return summary
  if (kind === 'closing') return shortClosing(text)
  const plain = withoutStart(text)
  return shorten(plain, SHORT_LENGTH, firstSentence(plain).length)
}
