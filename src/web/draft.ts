import { quoteOf, taggedPeople, tagsEveryone, unknownTag } from '../shared/tags.ts'
import type { Asleep, Item, Outgoing, Person, PersonState } from '../shared/types.ts'

/** What the user is writing. */
export interface Draft {
  text: string
  answers: { itemId: string; personId: string; quote: string } | null
  urgent: boolean
  /** In a chat: the members who get it, when a message is sent again to those who didn't. */
  only?: string[]
  /** `only` comes from a suggested reply, and ends with it. */
  onlyAsker?: true
  /** Chosen session per person, for people who have several. */
  sessions: Readonly<Record<string, string>>
  /** The sent message that is being rewritten, and what was in the text box before. */
  edits?: { id: string; before: Draft }
  /** The last message that was sent from this draft, and its id. */
  lastTry: { content: string; id: string } | null
}
export const EMPTY_DRAFT: Draft = { text: '', answers: null, urgent: false, sessions: {}, lastTry: null }

export interface DraftReceiver { person: Person; sessions: string[]; session: string | null; /** The chosen session, when it is no longer open. */ closed: string | null; /** Nobody is awake: sending opens this session again. */ asleep?: Asleep; /** Why nothing can be sent to them. */ blocked?: string; /** The session is the one the user has chosen for all messages. */ isSettled?: true; /** The session the user had chosen for all messages is closed. */ lost?: string; /** The user hasn't chosen the session. */ isDefault?: true }

/** The open session a message came from, which gets the answer. */
export const sessionOf = ({ sessionId }: Pick<Item, 'sessionId'>, states: PersonState[]): string | undefined =>
  (sessionId ? states.flatMap((s) => s.consoles ?? []).find((c) => c.sessionId === sessionId)?.name : undefined)

/** What the server needs to know about a receiver. */
export const addressOf = ({ person, session, asleep }: DraftReceiver): { personId: string; session: string; wake?: string } =>
  ({ personId: person.id, session: session!, ...(asleep && { wake: asleep.sessionId }) })

/** The text without the quote at its beginning. */
const ownText = ({ text, answers }: Draft) => (answers && text.startsWith(answers.quote) ? text.slice(answers.quote.length) : text)

export const hasContent = (draft: Draft): boolean => ownText(draft).trim() !== ''

/** Whether there is anything to cancel. */
export const isStarted = (draft: Draft): boolean => draft.text !== '' || draft.answers !== null || draft.only !== undefined || draft.edits !== undefined

/** A suggested reply is only for the one who asked. What comes after it is for everyone in the chat again. */
const withoutAsker = ({ onlyAsker, ...draft }: Draft): Draft => (onlyAsker ? { ...draft, only: undefined } : draft)

export function withText(draft: Draft, text: string): Draft {
  const next = { ...draft, text }
  return hasContent(next) ? next : withoutAsker(next)
}

/** The answer goes to the session that asked, when it is known. */
export function withAnswer(draft: Draft, item: Item, session?: string): Draft {
  if (item.from.type !== 'person') return draft
  const quote = quoteOf(item)
  const { personId } = item.from
  const sessions = session ? { ...draft.sessions, [personId]: session } : draft.sessions
  return { ...withoutAsker(draft), text: quote + ownText(draft), answers: { itemId: item.id, personId, quote }, sessions }
}

/** Puts a suggested reply into the text box, as an answer to the message it is for. */
export function withSuggestion(draft: Draft, item: Item, text: string, { session, tag, only }: { session: string | undefined; tag: string | null; /** In a chat with several members: the one who asks. */ only: string | null }): Draft {
  const answer = withAnswer({ ...draft, text: tag ? `@${tag} ${text}` : text, answers: null }, item, session)
  return only ? { ...answer, only: [only], onlyAsker: true } : answer
}

export const withoutAnswer = (draft: Draft): Draft => ({ ...withoutAsker(draft), text: ownText(draft), answers: null })

/** Gives a message that wasn't sent back, in front of what is being written now. */
export function withOldMessage(draft: Draft, { text, outgoing, to }: Item): Draft {
  const answers = outgoing?.answers && to?.type === 'person' ? { itemId: outgoing.answers, personId: to.personId, quote: '' } : draft.answers
  return { ...draft, text: [text, draft.text].filter((t) => t !== '').join('\n\n'), answers, urgent: outgoing?.urgent ?? false }
}

/** Puts a sent message into the text box, to write a new version. `asked` is the message it answers. */
export function withEdit(draft: Draft, item: Item, asked: Item | undefined, chatSize?: number): Draft {
  const to = (item.copies ?? [item]).flatMap((c) => (c.to?.type === 'person' ? [c.to.personId] : []))
  // The new version belongs in the session that has the old one.
  const sessions = Object.fromEntries((item.copies ?? [item]).flatMap((c) => (c.to?.type === 'person' && c.outgoing?.session ? [[c.to.personId, c.outgoing.session]] : [])))
  const answers = asked?.from.type === 'person' ? { itemId: asked.id, personId: asked.from.personId, quote: '' } : null
  return {
    ...EMPTY_DRAFT, text: item.text, answers, sessions, urgent: item.outgoing?.urgent ?? false,
    ...(chatSize !== undefined && to.length < chatSize && { only: to }), edits: { id: item.id, before: draft.edits?.before ?? draft },
  }
}

/** After a new version was sent: what was there before, and what was typed in the meantime. */
export const afterEdit = (before: Draft, typed: string | null): Draft =>
  (typed === null ? before : { ...before, text: [before.text, typed].filter((t) => t !== '').join('\n\n') })

export function receiverFor(person: Person, draft: Draft, states: PersonState[]): DraftReceiver {
  const state = states.find((s) => s.personId === person.id)
  const sessions = [...new Set(state?.sessions ?? [])]
  if (state?.roleProblem) return { person, sessions, session: null, closed: null, blocked: state.roleProblem.reason }
  if (sessions.length === 0 && state?.asleep) return { person, sessions, session: state.asleep.name, closed: null, asleep: state.asleep }
  const forAll = state?.chosen
  const chosen = draft.sessions[person.id]
  if (chosen !== undefined) {
    // Never another session than the chosen one.
    const isOpen = sessions.includes(chosen)
    return { person, sessions, session: isOpen ? chosen : null, closed: isOpen ? null : chosen, ...(isOpen && forAll?.isOpen && forAll.name === chosen && { isSettled: true }) }
  }
  if (forAll?.isOpen) return { person, sessions, session: forAll.name, closed: null, isSettled: true }
  return { person, sessions, session: sessions.length === 1 ? sessions[0]! : null, closed: null, ...(forAll && { lost: forAll.name }) }
}

/** Set for a message to everyone. An urgent one needs a tag: without it the user ticks the agents one by one. */
export function audienceOf(draft: Draft, people: Person[]): NonNullable<Outgoing['audience']> | null {
  const text = ownText(draft)
  if (tagsEveryone(text)) return 'all'
  return hasContent(draft) && !draft.urgent && !draft.answers && taggedPeople(text, people).length === 0 && !unknownTag(text, people) ? 'affected' : null
}

/** A mistyped name, when nobody else would get the message. */
export const strangerIn = (draft: Draft, people: Person[]): string | null => {
  const text = ownText(draft)
  return !draft.answers && !tagsEveryone(text) && taggedPeople(text, people).length === 0 ? unknownTag(text, people) : null
}

/** Someone with several sessions gets a message to everyone where the work is, unless the user chooses another one. */
function broadcastReceiver(person: Person, draft: Draft, states: PersonState[]): DraftReceiver {
  const receiver = receiverFor(person, draft, states)
  if (receiver.session || receiver.closed || receiver.blocked) return receiver
  const working = states.find((s) => s.personId === person.id)?.consoles?.find((c) => c.status === 'working')?.name
  return { ...receiver, session: working ?? receiver.sessions[0] ?? null, isDefault: true }
}

/** In a chat every member gets the message, without a tag. */
export const chatReceivers = (draft: Draft, members: Person[], states: PersonState[]): DraftReceiver[] =>
  members.filter((p) => !draft.only || draft.only.includes(p.id)).map((p) => broadcastReceiver(p, draft, states))

/** Everyone who is running, or else the author of the answered note and everyone tagged, with the session that gets the message. */
export function receiversOf(draft: Draft, people: Person[], states: PersonState[]): DraftReceiver[] {
  if (audienceOf(draft, people)) return people.map((p) => broadcastReceiver(p, draft, states)).filter((r) => r.sessions.length > 0 && !r.blocked)
  const tagged = taggedPeople(ownText(draft), people)
  return people.filter((p) => tagged.includes(p) || p.id === draft.answers?.personId).map((p) => receiverFor(p, draft, states))
}
