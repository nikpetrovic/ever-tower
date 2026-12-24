import { findSecrets } from './mask.ts'
import type { Item } from './types.ts'

/** Texts up to this length are always shown whole. */
const SHORT_LENGTH = 160
const sentences = new Intl.Segmenter('en', { granularity: 'sentence' })

/** Cuts between words, and never through a secret or after an opening code mark: a part of either would look wrong or give it away. */
export function shorten(text: string, length: number): string {
  if (text.length <= length) return text
  const secret = findSecrets(text).find((r) => r.start < length && r.end > length)
  const cut = text.slice(0, secret?.start ?? length)
  const words = secret || !cut.includes(' ') ? cut : cut.slice(0, cut.lastIndexOf(' '))
  const isInCode = words.split('`').length % 2 === 0
  return `${(isInCode ? words.slice(0, words.lastIndexOf('`')) : words).trimEnd()}…`
}

/** One line to show instead of a long text: its author's own summary, or else its first sentence. Null when the whole text is short. */
export function shortText({ kind, text, summary }: Item): string | null {
  if (kind === 'update' || text.length <= SHORT_LENGTH) return null
  if (summary) return summary
  const plain = text.replace(/^\[done[^\]]*\]\s*/i, '').replace(/^\d{4}-\d{2}-\d{2}\s*/, '')
  const [first] = sentences.segment(plain)
  return shorten((first?.segment ?? plain).replace(/\s+/g, ' ').trim(), SHORT_LENGTH)
}
