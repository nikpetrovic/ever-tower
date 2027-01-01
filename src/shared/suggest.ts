import { askingPart, asksApproval, asksIn, placeOf, toolOf } from './asks.ts'
import { isYesNo } from './answers.ts'
import { neededIn } from './needed.ts'
import type { Item, Person, PersonState } from './types.ts'

const WANTS_SECRET = /\b(?:password|passphrase|passcode|credential|secret|(?:api|access|private|license)[\s_-]?key|(?:access|api|auth\w*)[\s_-]?token)s?\b/i

/** "I need the password. Can you send it?" names it outside the question, so everything around it counts. */
export const wantsSecret = (item: Item): boolean => WANTS_SECRET.test(askingPart(item))

/** Whether a reply can be suggested: the message waits for an answer that can be given here, and wants no password. Nobody should say yes too easily, so not for an approval either. */
export const canSuggest = (item: Item, state: PersonState | undefined, author: Person | undefined): boolean =>
  item.from.type === 'person' && placeOf(item, state, toolOf(item, author))?.place === 'here' && neededIn(item.text).length === 0 && !wantsSecret(item) && !asksApproval(item)

/** A reply without any help, for questions with yes or no. */
export function fixedReply(item: Item): string | null {
  const asks = asksIn(item)
  if (asks.length === 0 || !asks.every(isYesNo)) return null
  return asks.length === 1 ? 'Yes, go ahead.' : 'Yes to all.'
}

/** The message that a suggestion is for: the one being answered, or else the newest that waits. Without `among`, also those the user hasn't seen whole. */
export function questionFor(items: Item[], answering: string | undefined, { people, states, among }: { people: Person[]; states: PersonState[]; among?: ReadonlySet<string> }): Item | undefined {
  const authorOf = ({ from }: Item) => (from.type === 'person' ? people.find((p) => p.id === from.personId) : undefined)
  const answered = new Set(items.flatMap((i) => (i.outgoing?.answers && i.outgoing.state !== 'failed' ? [i.outgoing.answers] : [])))
  const isOpen = (i: Item) => {
    const author = authorOf(i)
    return author !== undefined && !answered.has(i.id) && (!among || among.has(i.id)) && canSuggest(i, states.find((s) => s.personId === author.id), author)
  }
  if (answering !== undefined) return items.find((i) => i.id === answering && isOpen(i))
  return items.filter(isOpen).reduce<Item | undefined>((newest, i) => (newest && newest.at > i.at ? newest : i), undefined)
}
