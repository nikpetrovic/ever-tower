import { randomUUID } from 'node:crypto'
import { isChat } from '../shared/chat.ts'
import { CATCH_UP, catchUpText, isCatchUp } from '../shared/catchUp.ts'
import type { Missed } from '../shared/catchUp.ts'
import type { Conversation, Item, PersonState } from '../shared/types.ts'
import type { Outbox } from './outbox.ts'
import type { OutgoingRow, Store } from './store.ts'

interface Deps { store: Store; items: () => Item[]; states: () => PersonState[]; outbox: Pick<Outbox, 'carry' | 'hearsOthers'>; now?: () => number }
export type CatchUp = ReturnType<typeof createCatchUp>

const BACK_TO_MS = 7 * 24 * 60 * 60 * 1000
const RETRY_AFTER_MS = 60_000

/** Where someone gets it: where they work, like a message to everyone. Null while they can't be reached. Nobody is woken for it. */
export const reachableSession = (state: PersonState | undefined): string | null => {
  if (!state || state.roleProblem || state.lost) return null
  return state.consoles?.find((c) => c.status === 'working' && state.sessions.includes(c.name))?.name ?? state.sessions[0] ?? null
}

/** Brings those up to date who couldn't be reached when the user wrote to a conversation. */
export function createCatchUp({ store, items, states, outbox, now = Date.now }: Deps) {
  const underWay = new Set<string>()
  const failedAt = new Map<string, number>()
  /** When a session in pi got words of other agents, and so can only read and answer. */
  const limitedAt = new Map<string, string>()

  const missedIn = (chat: Conversation, person: string, rows: OutgoingRow[]): Missed[] => {
    const people = store.people()
    const first = rows.map((r) => r.at).toSorted()[0]!
    const answers = items().flatMap((i): Missed[] => (i.chat === chat.id && i.at >= first && i.to?.type === 'you' && i.from.type === 'person' && i.from.personId !== person
      ? [{ at: i.at, by: people.find((p) => p.id === (i.from as { personId: string }).personId)?.name ?? 'Someone', text: i.text }] : []))
    return [...rows.map((r) => ({ at: r.at, by: null, text: r.text, ...(r.background && { isBackground: true }) })), ...answers]
  }

  /** The same rule as for any message of the user that brings along what agents said. */
  const carry = async (chat: Conversation, to: { personId: string; session: string }, rows: OutgoingRow[]): Promise<boolean> => {
    const missed = missedIn(chat, to.personId, rows)
    const yours = missed.filter((m) => m.by === null)
    const hears = yours.length === missed.length ? 'yes' : outbox.hearsOthers(to)
    const send = (text: string, limited: boolean) => outbox.carry({ id: `${CATCH_UP}${randomUUID()}:${to.personId}`, to, chat, text, rows, limited })
    // Once limited, only something the user wrote after that lifts the limit, whatever fails or changes in between.
    const key = `${to.personId} ${to.session}`
    const since = limitedAt.get(key)
    const staysLimited = since !== undefined && rows.every((r) => r.at <= since)
    const sendLimited = async (text: string): Promise<boolean> => {
      // Before it is sent: it counts also when nobody knows whether it arrived.
      const at = new Date(now()).toISOString()
      const isSent = await send(text, true)
      if (isSent) limitedAt.set(key, at)
      return isSent
    }
    if (staysLimited) return sendLimited(hears === 'no' ? catchUpText(chat.name, yours, 'left out') : catchUpText(chat.name, missed, 'limited'))
    if (hears === 'yes') return send(catchUpText(chat.name, missed), false)
    if (hears === 'limited' && await sendLimited(catchUpText(chat.name, missed, 'limited'))) return true
    // Paused, or an add-on that is too old to limit pi.
    return send(catchUpText(chat.name, yours, 'left out'), false)
  }

  const bring = async (person: string, waiting: OutgoingRow[]): Promise<void> => {
    const chats = store.conversations().filter((c) => !c.closed && Array.isArray(c.members) && c.members.includes(person))
    const hasOthers = (chat: Conversation) => {
      const rows = waiting.filter((r) => r.chat === chat.id)
      return rows.length > 0 && missedIn(chat, person, rows).some((m) => m.by !== null)
    }
    // What limits pi comes last: a message with only the user's words would lift the limit.
    for (const chat of [...chats.filter((c) => !hasOthers(c)), ...chats.filter(hasOthers)]) {
      const session = reachableSession(states().find((s) => s.personId === person))
      // The user may have taken something back in the meantime.
      const still = new Set(store.waitingOutgoing().map((r) => r.id))
      const rows = waiting.filter((r) => r.chat === chat.id && still.has(r.id))
      if (session === null) return
      if (rows.length === 0) continue
      const isSent = await carry(chat, { personId: person, session }, rows)
      if (!isSent) {
        failedAt.set(person, now())
        return
      }
      failedAt.delete(person)
    }
  }

  return {
    /**
     * Once, for conversations from before messages waited for anyone: finds who has no copy of a message.
     * Only messages that went to several agents, and to nobody by name: any other may have been meant for one of them.
     */
    findOlder(): void {
      if (!store.beginCatchingUp()) return
      const since = new Date(now() - BACK_TO_MS).toISOString()
      const people = store.people().filter((p) => !p.former && !p.candidate)
      const sent = store.facts().outgoing.filter((o) => o.chat && o.at >= since && !o.removes && !o.removedAt && !o.urgent && !isCatchUp(o.id) && o.id.endsWith(`:${o.to}`))
      const messages = Map.groupBy(sent, (o) => o.id.slice(0, -o.to.length - 1))
      store.transaction(() => {
        for (const chat of store.conversations().filter((c) => isChat(c) && !c.closed)) {
          const members = people.filter((p) => chat.members.includes(p.id))
          for (const [id, copies] of messages) {
            const [first] = copies
            if (first!.chat !== chat.id || !first!.also || first!.text.trimStart().startsWith('@')) continue
            for (const { id: to } of members.filter((p) => !copies.some((c) => c.to === p.id))) {
              store.addOutgoing({ id: `${id}:${to}`, at: first!.at, to, text: first!.text, urgent: false, answers: null, chat: chat.id, background: true, state: 'waiting', reason: null, msgId: null })
            }
          }
        }
      })
    },
    /** Looks who is back. Cheap, so it can be called after every change. */
    look(): void {
      for (const [person, rows] of Map.groupBy(store.waitingOutgoing(), (r) => r.to)) {
        if (underWay.has(person) || now() - (failedAt.get(person) ?? -Infinity) < RETRY_AFTER_MS) continue
        if (reachableSession(states().find((s) => s.personId === person)) === null) continue
        underWay.add(person)
        bring(person, rows).catch((error) => { failedAt.set(person, now()); console.error(error) }).finally(() => underWay.delete(person))
      }
    },
  }
}
