import type { Item, Outgoing } from './types.ts'

const FIRST_LINE: Record<NonNullable<Outgoing['audience']>, string> = {
  all: 'TO EVERYONE: please reply, even if this changes nothing for you.',
  affected: 'TO EVERYONE: reply only if this affects your work. Otherwise carry on and don’t reply.',
}

/** What is really sent: agents recognise an urgent message, and one to everyone, by its first lines. */
export const sentText = ({ text, urgent, audience }: Pick<Outgoing, 'urgent' | 'audience'> & { text: string }): string =>
  [urgent && 'URGENT', audience && FIRST_LINE[audience], text].filter((line) => line !== false && line !== undefined).join('\n')

/** Every agent gets its own copy, named after the message and the agent. */
const messageId = ({ id, outgoing, to }: Item): string | null =>
  outgoing?.audience && to?.type === 'person' && id.endsWith(`:${to.personId}`) ? id.slice(0, -to.personId.length - 1) : null

/** Shows a message to everyone once, in the place of its first copy. */
export function gather(items: Item[]): Item[] {
  const copies = Map.groupBy(items, messageId)
  return items.flatMap((item): Item[] => {
    const id = messageId(item)
    if (id === null) return [item]
    const own = copies.get(id)!
    return own[0] === item ? [{ ...item, id, copies: own }] : []
  })
}
