import { asked } from '../shared/meeting.ts'
import type { Item, Person } from '../shared/types.ts'
import type { Facts, LetterRow } from './store.ts'

/** How the ids of messages begin that the user has had passed on from a reply. */
const PASSED = 'pass:'
export const passedId = (itemId: string, to: string): string => `${PASSED}${itemId}:${to}`
export const isPassed = (letterId: string): boolean => letterId.startsWith(PASSED)

/** Adds to closing replies which colleagues they address, and who of them has got it from here. Whether they could write themselves is not known here. */
export function withMissed(items: Item[], people: Person[], { sends, receipts }: Pick<Facts, 'sends' | 'receipts'>, /** What was passed on in conversations with candidates. */ meetings: Pick<LetterRow, 'from' | 'to' | 'at'>[]): Item[] {
  const given = new Map(sends.filter((s) => isPassed(s.toolUseId) && s.ok !== false).map((s) => [s.toolUseId, s]))
  const read = new Set(receipts.map((r) => r.msgId))
  const colleagues = people.filter((p) => !p.former && !p.candidate)
  return items.map((i) => {
    const { from } = i
    if (i.kind !== 'closing' || from.type !== 'person' || !i.text.includes('@')) return i
    const addressed = colleagues.some((p) => p.id === from.personId) ? asked(i.text, colleagues.filter((p) => p.id !== from.personId)) : []
    const open = addressed.filter((p) => !meetings.some((m) => m.from === from.personId && m.to === p.id && m.at >= i.at))
    const passed = open.filter((p) => given.has(passedId(i.id, p.id))).map((p) => ({ personId: p.id, isRead: read.has(passedId(i.id, p.id)) }))
    const missed = open.filter((p) => !given.has(passedId(i.id, p.id))).map((p) => p.id)
    return { ...i, ...(missed.length > 0 && { missed }), ...(passed.length > 0 && { passed }) }
  })
}
