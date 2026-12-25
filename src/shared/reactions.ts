import type { Item, Reaction } from './types.ts'

const MOST_EMOJI = 5
const EMOJI = /^\p{RGI_Emoji}$/v
const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' })

/** Whether a text is nothing but a few emoji. */
export function isReaction(text: string): boolean {
  const signs = [...segmenter.segment(text.trim())].map((s) => s.segment).filter((s) => s.trim() !== '')
  return signs.length > 0 && signs.length <= MOST_EMOJI && signs.every((s) => EMOJI.test(s))
}

/** Shows reactions at the message they belong to, and not as messages of their own. */
export function attachReactions(items: Item[]): Item[] {
  const ids = new Set(items.map((i) => i.id))
  const isAttached = (i: Item) => i.reactsTo !== undefined && ids.has(i.reactsTo)
  const byMessage = Map.groupBy(items.filter(isAttached), (i) => i.reactsTo!)
  if (byMessage.size === 0) return items
  const toReaction = ({ from, text }: Item): Reaction[] => (from.type === 'person' ? [{ personId: from.personId, emoji: text.trim() }] : [])
  return items.filter((i) => !isAttached(i)).map((i) => (byMessage.has(i.id) ? { ...i, reactions: byMessage.get(i.id)!.flatMap(toReaction) } : i))
}
