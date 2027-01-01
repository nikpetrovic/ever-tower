import { randomUUID } from 'node:crypto'
import { ASK_FOR_AGREEMENT } from '../shared/agreement.ts'
import { isChat } from '../shared/chat.ts'
import { asked, askToIntroduce, LEFT_OUT, saidText } from '../shared/meeting.ts'
import { INTRODUCE } from '../shared/letter.ts'
import type { Said } from '../shared/meeting.ts'
import { isReaction } from '../shared/reactions.ts'
import type { Conversation, Item, Person, PersonState } from '../shared/types.ts'
import { reachableSession } from './catchUp.ts'
import type { Outbox } from './outbox.ts'
import type { GuestRow, Store } from './store.ts'

interface Sources { store: Store; people?: () => Person[]; items: () => Item[] }
interface Deps extends Sources { states: () => PersonState[]; send: Outbox['send']; /** Something can be passed on. */ onLetter: () => void; now?: () => number }
export type Meetings = ReturnType<typeof createMeetings>

const RETRY_AFTER_MS = 60_000
const MOST_TRIES = 5
/** After that, the candidate goes on without those who haven't answered. */
export const PATIENCE_MS = 15 * 60 * 1000
/** How often a candidate can ask colleagues before the user writes again. */
export const MOST_QUESTIONS = 6

export const isGuest = (p: Person): boolean => !p.former && !p.candidate
const meetingWith = (store: Store, candidate: string): Conversation | undefined => store.conversations().find((c) => isChat(c) && c.members.includes(candidate))

/** Who else is in the conversation with a candidate. Only within a transaction. */
export function setGuests(store: Store, candidate: Pick<Person, 'id'>, guests: string[]): void {
  const chat = meetingWith(store, candidate.id)
  if (!chat) return
  store.saveConversation({ ...chat, members: [candidate.id, ...guests] })
  store.setGuests(candidate.id, guests)
}

const isFrom = (i: Item, id: string) => i.from.type === 'person' && i.from.personId === id
const messageOf = (i: Item) => i.id.split(':')[0]!

/** What was said in the conversation with a candidate that someone there hasn't seen. Null for nothing, and in any other conversation.
 *  With `onlyYours`, the words of other agents are left out, and stay unseen. */
export function saidIn({ store, people = store.people, items }: Sources, chatId: string, person: string, onlyYours = false): { text: string; items: string[] } | null {
  const everyone = people()
  const chat = store.conversations().find((c) => c.id === chatId)
  if (!chat || chat.members === 'all' || chat.members.length < 2 || !everyone.some((p) => p.candidate && chat.members.includes(p.id))) return null
  const seen = store.passedTo(person)
  const all = items().filter((i) => i.chat === chatId)
  const wasTold = new Set(all.filter((i) => i.to?.type === 'person' && i.to.personId === person).map(messageOf))
  const isNew = (i: Item) => !seen.has(i.id) && (i.from.type === 'you'
    ? !wasTold.has(messageOf(i)) && !i.id.startsWith(INTRODUCE) && i.text !== ASK_FOR_AGREEMENT && i.outgoing?.state !== 'failed'
    : i.to?.type === 'you' && i.from.type === 'person' && chat.members.includes(i.from.personId) && !isFrom(i, person) && !isReaction(i.text))
  const nameOf = (i: Item) => everyone.find((p) => i.to?.type === 'person' && p.id === i.to.personId)?.name ?? 'someone else'
  const unseen = all.filter(isNew).toSorted((a, b) => a.at.localeCompare(b.at))
  const fresh = onlyYours ? unseen.filter((i) => i.from.type === 'you') : unseen
  const said = [...Map.groupBy(fresh, (i) => (i.from.type === 'you' ? messageOf(i) : i.id)).values()].flatMap((copies): Said[] => {
    const first = copies[0]!
    const by = everyone.find((p) => isFrom(first, p.id))
    return first.from.type === 'you' ? [{ by: null, to: copies.map(nameOf), text: first.text }] : by ? [{ by, to: [], text: first.text }] : []
  })
  const isLess = fresh.length < unseen.length
  return said.length > 0 || isLess ? { text: [said.length > 0 && saidText(said), isLess && LEFT_OUT].filter(Boolean).join('\n\n'), items: fresh.map((i) => i.id) } : null
}

/** Colleagues introduce the work to a candidate. EverTower brings what they say, and the questions between them. */
export function createMeetings({ store, people = store.people, items, states, send, onLetter, now = Date.now }: Deps) {
  const failedAt = new Map<string, number>()
  const time = () => new Date(now()).toISOString()
  const sessionOf = (id: string) => reachableSession(states().find((s) => s.personId === id))

  const passOn = (chat: string, from: string, to: string): boolean => {
    const unseen = saidIn({ store, people, items }, chat, to)
    if (!unseen) return false
    store.transaction(() => {
      store.addMeetingLetter({ id: randomUUID(), from, to, at: time(), text: unseen.text, chat })
      store.setPassed(unseen.items, to)
    })
    return true
  }
  const introduce = (candidate: Person, chat: string, { person, tries }: GuestRow, session: string) => {
    const key = `${candidate.id} ${person}`
    if (now() - (failedAt.get(key) ?? -Infinity) < RETRY_AFTER_MS) return
    const id = `${INTRODUCE}${randomUUID()}`
    // Saved first, so that nobody is asked twice when EverTower is stopped in between.
    store.setGuest(candidate.id, person, 'asked', time(), tries + 1)
    const isLost = () => store.outgoingOf(id).every((o) => o.state === 'failed')
    send({ id, to: [{ personId: person, session }], text: askToIntroduce(candidate), urgent: false, answers: null, chat }).catch((error) => console.error(error)).finally(() => {
      if (!isLost()) return
      failedAt.set(key, now())
      store.setGuest(candidate.id, person, 'new', time(), tries + 1)
    })
  }

  const lookAt = (candidate: Person, chat: string, guests: Person[]): boolean => {
    const said = items().filter((i) => i.chat === chat)
    const rows = () => store.guests(candidate.id).filter((r) => guests.some((g) => g.id === r.person))
    for (const r of rows().filter((r) => r.state === 'asked')) {
      if (said.some((i) => isFrom(i, r.person) && i.to?.type === 'you' && i.at > r.at && !isReaction(i.text))) store.setGuest(candidate.id, r.person, 'answered', r.at, r.tries)
    }
    for (const r of rows().filter((r) => r.state === 'new' && r.tries < MOST_TRIES)) {
      const session = sessionOf(r.person)
      if (session !== null) introduce(candidate, chat, r, session)
    }
    let isAnything = false
    const lastYours = said.filter((i) => i.from.type === 'you' && !i.id.startsWith(INTRODUCE)).map((i) => i.at).toSorted().at(-1) ?? ''
    for (const question of said.filter((i) => isFrom(i, candidate.id) && i.to?.type === 'you')) {
      for (const { id } of asked(question.text, guests)) {
        if (store.passedTo(id).has(question.id)) continue
        if (store.meetingLetters().filter((l) => l.chat === chat && l.from === candidate.id && l.at > lastYours).length >= MOST_QUESTIONS) continue
        if (!passOn(chat, candidate.id, id)) continue
        store.setGuest(candidate.id, id, 'asked', time(), 0)
        isAnything = true
      }
    }
    const isAwaited = (r: GuestRow) => (r.state === 'asked' && now() - Date.parse(r.at) < PATIENCE_MS) || (r.state === 'new' && r.tries < MOST_TRIES && sessionOf(r.person) !== null)
    const answered = rows().filter((r) => r.state === 'answered')
    if (answered.length === 0 || rows().some(isAwaited)) return isAnything
    const last = said.findLast((i) => answered.some((r) => isFrom(i, r.person)))
    if (last?.from.type === 'person' && passOn(chat, last.from.personId, candidate.id)) isAnything = true
    answered.forEach((r) => store.setGuest(candidate.id, r.person, 'done', r.at, r.tries))
    return isAnything
  }

  return {
    /** Looks whom to ask, who has answered and who has a question. Cheap, so it can be called after every change. */
    look(): void {
      const everyone = people()
      let isAnything = false
      for (const candidate of everyone.filter((p) => p.candidate)) {
        const chat = meetingWith(store, candidate.id)
        const guests = everyone.filter((p) => isGuest(p) && chat?.members.includes(p.id))
        if (chat && guests.length > 0 && lookAt(candidate, chat.id, guests)) isAnything = true
      }
      if (isAnything) onLetter()
    },
  }
}
