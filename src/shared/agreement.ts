import type { Assignment } from './types.ts'

/** What the page sends for "Write down what we agreed". */
export const ASK_FOR_AGREEMENT = 'Please write down what we have agreed on, so that I can employ you with it. Answer in exactly this form, and leave out what we haven’t settled:\n\nTopic: a few words\nAssignment: the goal, the limits, what isn’t part of it, and the result I expect'

const AGREEMENT = /^[*_#\s]*Topic[*_]*:[*_]*[ \t]*(\S[^\n]*)\n\s*[*_#\s]*Assignment[*_]*:[*_]*\s*(\S[\s\S]*)$/im

/** Reads an answer to it. Null for anything else. */
export function agreementIn(message: string): Assignment | null {
  const [, topic, text] = AGREEMENT.exec(message) ?? []
  return topic && text ? { topic: topic.replace(/[*_]+$/, '').trim().slice(0, 60), text: text.trim().slice(0, 4000) } : null
}
