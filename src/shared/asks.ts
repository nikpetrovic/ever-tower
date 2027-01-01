import { neededIn } from './needed.ts'
import type { Console, Item, Person, PersonState } from './types.ts'

const segmenter = new Intl.Segmenter('en', { granularity: 'sentence' })

/** Sentences as written. Signs inside code and links end no sentence, and the end of bold text stays with the sentence it closes. */
export function sentencesOf(text: string): string[] {
  const covered = text.replace(/`[^`]*`/g, (code) => 'x'.repeat(code.length)).replace(/[?!.](?=\w)/g, 'x')
  const parts = [...segmenter.segment(covered)].map((s) => text.slice(s.index, s.index + s.segment.length))
  return parts.reduce<string[]>((done, part) => {
    const last = done.at(-1)
    return last !== undefined && last.split('**').length % 2 === 0 && part.startsWith('**')
      ? [...done.slice(0, -1), `${last}**`, part.slice(2)]
      : [...done, part]
  }, [])
}

/** Agents ask at the end. Questions further up are mostly rhetorical. */
const LAST_BLOCKS = 3
const LIST_MARK = /^\s*(?:\d+[.)]|[-*•])\s+/
const QUESTION = /\?(?=$|[\s"'”’)\]*])/
const REQUEST = /\bwaiting (?:for|on) you(?:r\b|\b)|\b(?:open|waiting) for you\b|\bplease (?:confirm|check|decide|choose|tell|answer|let)\b|\bneeds? your\b|\blet me know\b|\btell me (?:whether|which|what)\b/i
const NOTHING = /\b(?:nothing|none|no longer|not|isn['’]t|aren['’]t|don['’]t|doesn['’]t)\b/i
/** Asks only for the case that something goes wrong, so nothing waits for the user now. "If this looks good, let me know" does ask. */
const ONLY_IF = /^\W*(?:if|in case)\b[^,]*\b(?:again|wrong|fails?|breaks?|broken|missing|problems?|errors?)\b[^,]*,/i
/** Tells how agents work in general. */
const IN_GENERAL = /\bagents (?:\w+ )?need your\b/i
const withoutCode = (text: string) => text.replace(/`[^`]*`/g, ' ')

const lastPart = (text: string) => text.replace(/```[\s\S]*?(?:```|$)/g, '').trim().split(/\n\s*\n/).slice(-LAST_BLOCKS).join('\n')

function questionsIn(text: string): string[] {
  return text.split('\n').flatMap((line) => sentencesOf(line.replace(LIST_MARK, ''))).map((s) => s.trim()).filter((s) => {
    const words = withoutCode(s)
    return QUESTION.test(words) || (REQUEST.test(words) && ![NOTHING, ONLY_IF, IN_GENERAL].some((r) => r.test(words)))
  })
}

/** What a closing reply asks the user, word for word. Recognised by its wording, so it can be wrong. */
export const asksOf = (text: string): string[] => questionsIn(lastPart(text))

/** The part of a message that can ask something: the end of a closing reply, or a whole note. */
export const askingPart = (item: Item): string => (item.kind === 'closing' ? lastPart(item.text) : item.text)

/** What a message asks the user, word for word. */
export const asksIn = (item: Item): string[] => questionsIn(askingPart(item))

/** An answer from EverTower never counts as approval for these. Only the basic form: "is merged" asks for nothing. */
const APPROVAL = /\b(commit|push|merge|delete|deploy|publish|install|approve|allow)\b/gi
/** Says "yes" to something that was described before. */
const REFERS_BACK = /\b(?:go ahead|proceed|do (?:this|that|it|these|both))\b/i
const ELSEWHERE = /\bin (?:the|your|its|their) [^.?]{0,30}\b(?:session|console|terminal)\b/i

export interface AnswerPlace {
  /** Whether an answer from EverTower is enough. */
  place: 'here' | 'console' | 'both'
  why: 'approval' | 'elsewhere' | 'prompt' | 'closed' | null
  /** What needs an approval. */
  actions: string[]
  /** The session that asks, when it is known and open. */
  console: Console | null
  /** Whether the answer continues a closed session. */
  wakes: boolean
}

function approvalsIn(ask: string, context: string): string[] {
  const found = withoutCode(REFERS_BACK.test(ask) ? context : ask).match(APPROVAL) ?? []
  return [...new Set(found.map((a) => a.toLowerCase()))]
}

/** Whether a closing reply asks for something that only an answer in the console can approve. */
export const needsApproval = (text: string): boolean => asksOf(text).some((a) => approvalsIn(a, lastPart(text)).length > 0)

/** Whether any part of a message asks for an approval, whatever tool its author works in. */
export function asksApproval(item: Item): boolean {
  const context = askingPart(item)
  return questionsIn(context).some((ask) => approvalsIn(ask, context).length > 0)
}

/** An older message may come from the tool its author worked in before. */
export const toolOf = ({ sessionId, tool }: Pick<Item, 'sessionId' | 'tool'>, author: Person | undefined): Person['tool'] => (sessionId ? tool : author?.tool)

/** Where the user can answer an open message. Null when nothing is open. pi and Copilot take a message from EverTower as typed by the user, so it can approve too. */
export function placeOf(item: Item, state: PersonState | undefined, tool?: Person['tool']): AnswerPlace | null {
  if (item.forYou !== 'open') return null
  const consoles = state?.consoles ?? []
  // Any session of its author can read the answer to a note.
  const own = item.sessionId ? consoles.find((c) => c.sessionId === item.sessionId) : consoles[0]
  const asleep = consoles.length === 0 ? state?.asleep : undefined
  const wakes = asleep !== undefined && (!item.sessionId || item.sessionId === asleep.sessionId)
  const result = (place: AnswerPlace['place'], why: AnswerPlace['why'], actions: string[] = []): AnswerPlace => ({ place, why, actions, console: own ?? null, wakes })
  if (!own && !wakes) return result('console', 'closed')
  if (own?.status === 'waiting') return result('console', 'prompt')

  const context = askingPart(item)
  const questions = questionsIn(context)
  // What only the user can provide asks for nothing else, whatever the rest of the message says.
  const asks = questions.length > 0 ? questions : neededIn(item.text).length > 0 ? [] : [item.text]
  const approvals = asks.map((a) => (tool ? [] : approvalsIn(a, context)))
  const actions = [...new Set(approvals.flat())]
  const needsConsole = asks.map((a, i) => approvals[i]!.length > 0 || ELSEWHERE.test(a))
  if (!needsConsole.includes(true)) return result('here', null)
  return result(needsConsole.includes(false) ? 'both' : 'console', actions.length > 0 ? 'approval' : 'elsewhere', actions)
}
