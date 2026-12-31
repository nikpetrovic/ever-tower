import type { Assignment, Item } from './types.ts'

/** What the page sends when the user clicks "Employ" after a conversation. */
export const ASK_FOR_AGREEMENT = 'Please write down what we have agreed on, so that I can employ you with it. Answer in exactly this form, and leave out what we haven’t settled:\n\nTopic: a few words\nAssignment: the goal, the limits, what isn’t part of it, and the result I expect'

const AGREEMENT = /^[*_#\s]*Topic[*_]*:[*_]*[ \t]*(\S[^\n]*)\n\s*[*_#\s]*Assignment[*_]*:[*_]*\s*(\S[\s\S]*)$/im

/** Reads an answer to it. Null for anything else. */
export function agreementIn(message: string): Assignment | null {
  const [, topic, text] = AGREEMENT.exec(message) ?? []
  return topic && text ? { topic: topic.replace(/[*_]+$/, '').trim().slice(0, 60), text: text.trim().slice(0, 4000) } : null
}

export interface AgreementState {
  agreed: Assignment | null
  /** Asked, and no answer yet. */
  isWriting: boolean
  /** Something was said that isn't in it, so the candidate has to write it down first. */
  isOpen: boolean
  /** The candidate has answered, but not with an assignment. */
  isUnclear: boolean
  /** Why the question didn't arrive. */
  failed: string | null
}
/** Where a conversation with a candidate is. The items have to be in their order. */
export function agreementState(items: Item[]): AgreementState {
  const written = items.map((i) => (i.from.type === 'person' ? agreementIn(i.text) : null))
  const isYours = (i: Item) => i.from.type === 'you'
  const [lastWritten, lastYours, lastAsked, lastTheirs] = [written.findLastIndex((a) => a !== null), items.findLastIndex(isYours), items.findLastIndex((i) => isYours(i) && i.text === ASK_FOR_AGREEMENT), items.findLastIndex((i) => i.from.type === 'person')]
  const asked = items[lastAsked]
  const isLatest = lastAsked >= 0 && lastAsked === lastYours
  const failed = isLatest && asked?.outgoing?.state === 'failed' ? asked.outgoing.reason ?? 'The question didn’t arrive.' : null
  const isWriting = isLatest && failed === null && lastTheirs < lastAsked
  return { agreed: written[lastWritten] ?? null, isWriting, isOpen: lastYours > lastWritten && !isWriting, isUnclear: isLatest && lastTheirs > lastAsked && lastWritten < lastAsked, failed }
}
