import { isChat } from './chat.ts'
import type { Conversation, Item, Party } from './types.ts'

export interface Filters {
  kinds: ReadonlySet<Item['kind']>
  /** Person id, or null for everyone. */
  onlyFrom: string | null
}

const personId = (p: Party | null) => (p?.type === 'person' ? p.personId : null)

function belongs(item: Item, conversation: Conversation): boolean {
  if (isChat(conversation)) return item.chat === conversation.id
  const { members, updates } = conversation
  const isMember = (p: Party | null) => members === 'all' || (p?.type === 'person' && members.includes(p.personId))
  if (item.kind === 'update') return updates !== 'none' && isMember(item.from)
  if (updates === 'only') return false
  if (item.from.type === 'you') return isMember(item.to)
  // Notes for the user always go with their author, so they are never hidden by accident.
  return isMember(item.from) && (item.to === null || item.to.type === 'you' || isMember(item.to))
}

/** The user's own messages have no button of their own, so they are always there. */
export function selectItems(items: Item[], conversation: Conversation, { kinds, onlyFrom }: Filters): Item[] {
  return items
    .filter((i) => (i.outgoing !== null || kinds.has(i.kind)) && (onlyFrom === null || personId(i.from) === onlyFrom) && belongs(i, conversation))
    .toSorted((a, b) => a.at.localeCompare(b.at))
}
