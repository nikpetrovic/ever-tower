import { asksIn } from './asks.ts'
import type { AnswerPlace } from './asks.ts'
import type { Item } from './types.ts'

/** A question that begins with one of these words, possibly after "When …," or "Separately,". */
const YES_NO = /(?:^|[,:;–—]\s+|\b(?:and|so)\s+)(?:should|shall|do|does|did|is|are|can|could|may|would|will|want|has|have|ok|okay|ready|agreed|correct|right)\b/i
/** Needs more than a yes or no. */
const OPEN_QUESTION = /(?:^|[,:;–—]\s+)(?:which|what|how|why|where|who|whose)\b|\bor\b/i
const CONFIRM = /\bplease confirm\b|\byour (?:ok|okay|approval|confirmation|permission|go-ahead)\b/i

function isYesNo(ask: string): boolean {
  const words = ask.replace(/`[^`]*`/g, 'x').replace(/[*_"“”]/g, '').trim()
  return !OPEN_QUESTION.test(words) && (CONFIRM.test(words) || (words.includes('?') && YES_NO.test(words)))
}

/** Answers the user can send with one click. Recognised by the wording of the question, and none when in doubt. */
export function readyAnswers(item: Item, place: AnswerPlace | null): string[] {
  // The agent doesn't get the answer, or wants it somewhere else.
  if (!place || place.why === 'closed' || place.why === 'prompt' || place.why === 'elsewhere') return []
  const asks = asksIn(item)
  if (asks.length === 0 || !asks.every(isYesNo)) return []
  return asks.length === 1 ? ['Yes', 'No'] : ['Yes to all', 'No to all']
}
