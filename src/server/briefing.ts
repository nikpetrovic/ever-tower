import { randomUUID } from 'node:crypto'
import { announceText, askText, briefersOf, summaryText } from '../shared/briefing.ts'
import { isChat } from '../shared/chat.ts'
import type { Item, PersonState } from '../shared/types.ts'
import { reachableSession } from './catchUp.ts'
import type { Outbox } from './outbox.ts'
import type { BriefingRow, Store } from './store.ts'

interface Deps {
  store: Store; items: () => Item[]; states: () => PersonState[]; send: Outbox['send']
  /** Whether someone could pass on a briefing now. */
  canWrite: (personId: string) => boolean
  now?: () => number
}
export type Briefing = ReturnType<typeof createBriefing>

const RETRY_AFTER_MS = 60_000
const MOST_TRIES = 5
/** After that, the coordinator goes on without those who were asked but haven't answered. */
export const PATIENCE_MS = 15 * 60 * 1000

/** Has the colleagues of a new coordinator tell it how things stand, once. */
export function createBriefing({ store, items, states, send, canWrite, now = Date.now }: Deps) {
  const underWay = new Set<string>()
  const failedAt = new Map<string, number>()
  const time = () => new Date(now()).toISOString()
  const sessionOf = (id: string) => reachableSession(states().find((s) => s.personId === id))
  const isReady = (id: string) => sessionOf(id) !== null && canWrite(id)
  const nameOf = (id: string) => store.people().find((p) => p.id === id)?.name ?? id
  const mayTry = (key: string) => !underWay.has(key) && now() - (failedAt.get(key) ?? -Infinity) >= RETRY_AFTER_MS

  /** True unless it certainly didn't arrive. */
  const tell = async (personId: string, text: string, chat?: string): Promise<boolean> => {
    const session = sessionOf(personId)
    if (session === null) return false
    const id = randomUUID()
    await send({ id, to: [{ personId, session }], text, urgent: false, answers: null, ...(chat && { chat }) })
    return store.outgoingOf(id).every((o) => o.state !== 'failed')
  }
  const doing = (key: string, work: () => Promise<boolean>) => {
    if (!mayTry(key)) return
    underWay.add(key)
    work().catch((error) => { console.error(error); return false }).then((isDone) => { if (isDone) failedAt.delete(key); else failedAt.set(key, now()) }).finally(() => underWay.delete(key))
  }

  const ask = ({ person, colleague }: BriefingRow) => doing(`${person} ${colleague}`, async () => {
    const newcomer = store.people().find((p) => p.id === person)!
    // Saved first, so that nobody is asked twice when EverTower is stopped in between.
    store.setAsked(person, colleague, time())
    return tell(colleague, askText(newcomer)).catch((error) => { console.error(error); return false }).then((isAsked) => { if (!isAsked) store.setNotAsked(person, colleague); return isAsked })
  })
  const hasBriefed = ({ person, colleague, asked }: BriefingRow, all: Item[]) => asked !== null && all.some((i) =>
    i.via === 'message' && i.at >= asked && i.from.type === 'person' && i.from.personId === colleague && i.to?.type === 'person' && i.to.personId === person)
  const summarise = (person: string, done: BriefingRow[], missing: BriefingRow[]) => doing(person, async () => {
    const chat = store.conversations().find((c) => isChat(c) && !c.closed && c.members.length === 1 && c.members[0] === person)?.id
    store.setSummary(person, time())
    const isTold = await tell(person, summaryText(done.map((b) => nameOf(b.colleague)), missing.map((b) => nameOf(b.colleague))), chat).catch((error) => { console.error(error); return false })
    if (!isTold) store.setSummary(person, null)
    return isTold
  })

  const lookAt = (person: string, all: BriefingRow[], feed: () => Item[]) => {
    const isThere = (id: string) => store.people().some((p) => p.id === id && !p.former && !p.candidate)
    if (!isThere(person)) return
    const rows = all.filter((b) => isThere(b.colleague))
    for (const b of rows.filter((b) => !b.done && hasBriefed(b, feed()))) {
      store.setBriefed(person, b.colleague)
      b.done = true
    }
    for (const b of rows) if (!b.done && b.asked === null && b.tries < MOST_TRIES && isReady(b.colleague)) ask(b)
    const done = rows.filter((b) => b.done)
    if (done.length === 0 || store.hasSummary(person)) return
    const isAwaited = (b: BriefingRow) => !b.done && (b.asked !== null ? now() - Date.parse(b.asked) < PATIENCE_MS : b.tries < MOST_TRIES && isReady(b.colleague))
    if (!rows.some(isAwaited) && sessionOf(person) !== null) summarise(person, done, rows.filter((b) => !b.done))
  }

  return {
    /** Saves who briefs a new coordinator. Returns what the coordinator should know about it, or nothing. */
    begin(person: string, chosen: string[]): string | null {
      const people = store.people()
      const newcomer = people.find((p) => p.id === person)
      const briefers = newcomer ? briefersOf(newcomer, people).filter((p) => chosen.includes(p.id)) : []
      if (briefers.length === 0) return null
      store.transaction(() => briefers.forEach((p) => store.addBriefing(person, p.id, time())))
      const [coming, later] = [briefers.filter((p) => isReady(p.id)), briefers.filter((p) => !isReady(p.id))]
      return announceText(coming.map((p) => p.name), later.map((p) => p.name))
    },
    /** Looks whom to ask and who has answered. Cheap, so it can be called after every change. */
    look(): void {
      const open = store.briefings().filter((b) => !b.done || !store.hasSummary(b.person))
      if (open.length === 0) return
      let feed: Item[] | null = null
      for (const [person, rows] of Map.groupBy(store.briefings().filter((b) => open.some((o) => o.person === b.person)), (b) => b.person)) lookAt(person, rows, () => (feed ??= items()))
    },
  }
}
