import type { Item } from './types.ts'

const NOT_SENT: readonly string[] = ['failed', 'unknown']

/** What the user wrote to the author after a message, or as an answer to it, also when it wasn't sent. */
export function lastTryFor(items: Item[], asked: Item): Item | undefined {
  const { from } = asked
  if (from.type !== 'person') return undefined
  return items.filter((i) => i.outgoing && i.to?.type === 'person' && i.to.personId === from.personId
    && (i.outgoing.answers === asked.id || (i.outgoing.answers === null && !i.outgoing.audience && i.at > asked.at)))
    .toSorted((a, b) => a.at.localeCompare(b.at)).at(-1)
}

/** The user's answer, once it is on its way. It doesn't say whether an approval in the console is still missing. */
export function answerTo(items: Item[], asked: Item): Item | undefined {
  const last = lastTryFor(items, asked)
  return last && !NOT_SENT.includes(last.outgoing!.state) ? last : undefined
}
