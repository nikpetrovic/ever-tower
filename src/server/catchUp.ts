import { randomUUID } from 'node:crypto'
import { isChat } from '../shared/chat.ts'
import { CATCH_UP, catchUpText, isCatchUp } from '../shared/catchUp.ts'
import type { Missed } from '../shared/catchUp.ts'
import type { Conversation, Item, PersonState } from '../shared/types.ts'
import type { Outbox } from './outbox.ts'
import type { OutgoingRow, Store } from './store.ts'

interface Deps { store: Store; items: () => Item[]; states: () => PersonState[]; outbox: Pick<Outbox, 'carry' | 'hearsOthers' | 'staysLimited' | 'alone'>; now?: () => number }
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

  const missedIn = (chat: Conversation, person: string, rows: OutgoingRow[]): Missed[] => {
    const people = store.people()
    const first = rows.map((r) => r.at).toSorted()[0]!
    const answers = items().flatMap((i): Missed[] => (i.chat === chat.id && i.at >= first && i.to?.type === 'you' && i.from.type === 'person' && i.from.personId !== person
      ? [{ at: i.at, by: people.find((p) => p.id === (i.from as { personId: string }).personId)?.name ?? 'Someone', text: i.text }] : []))
    return [...rows.map((r) => ({ at: r.at, by: null, text: r.text, ...(r.background && { isBackground: true }) })), ...answers]
  }

  /** What still waits now: the user may have changed something or taken it back, or closed the conversation. */
  const stillWaiting = (chat: Conversation, person: string, rows: OutgoingRow[]): OutgoingRow[] => {
    const now = store.conversations().find((c) => c.id === chat.id)
    if (!now || now.closed || !now.members.includes(person)) return []
    const ids = new Set(rows.map((r) => r.id))
    return store.waitingOutgoing().filter((r) => r.chat === chat.id && r.to === person && ids.has(r.id))
  }
  /** The same rule as for any message of the user that brings along what agents said. True when nothing is left to bring. */
  const carry = async (chat: Conversation, to: { personId: string; session: string }, waiting: OutgoingRow[]): Promise<boolean> => {
    const rows = stillWaiting(chat, to.personId, waiting)
    if (rows.length === 0) return true
    const missed = missedIn(chat, to.personId, rows)
    const yours = missed.filter((m) => m.by === null)
    const hears = yours.length === missed.length ? 'yes' : outbox.hearsOthers(to)
    const send = (text: string, limited: boolean, carried = rows) => outbox.carry({ id: `${CATCH_UP}${randomUUID()}:${to.personId}`, to, chat, text, rows: carried, limited })
    // Once limited, only something the user wrote after that lifts the limit, whatever fails or changes in between.
    if (outbox.staysLimited(to, rows)) return send(hears === 'no' ? catchUpText(chat.name, yours, 'left out') : catchUpText(chat.name, missed, 'limited'), true)
    if (hears === 'yes') return send(catchUpText(chat.name, missed), false)
    if (hears === 'limited' && await send(catchUpText(chat.name, missed, 'limited'), true)) return true
    // Paused, or an add-on that is too old to limit pi.
    const left = stillWaiting(chat, to.personId, rows)
    if (left.length === 0) return true
    return send(catchUpText(chat.name, missedIn(chat, to.personId, left).filter((m) => m.by === null), 'left out'), false, left)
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
      const rows = stillWaiting(chat, person, waiting)
      if (session === null) return
      if (rows.length === 0) continue
      const to = { personId: person, session }
      const isSent = await outbox.alone(to, () => carry(chat, to, rows))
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
