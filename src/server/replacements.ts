import { randomUUID } from 'node:crypto'
import { cancelledText, farewellText, handoverText, newsText, problemOfReplacing, toldOf, welcomeText } from '../shared/replacement.ts'
import type { Item, Person, PersonState, ReplacementState, TowerEvent } from '../shared/types.ts'
import { PATIENCE_MS } from './briefing.ts'
import { reachableSession } from './catchUp.ts'
import type { Outbox } from './outbox.ts'
import { replaceWith } from './roster.ts'
import type { OwnedSession } from './roster.ts'
import type { ReplacementPart, ReplacementRow, Store } from './store.ts'

interface Deps {
  store: Store; items: () => Item[]; states: () => PersonState[]; send: Outbox['send']
  /** Whether someone could write a handover now. */
  canWrite: (personId: string) => boolean
  sessionsOf: (personId: string) => OwnedSession[]
  /** The team has changed. */
  onChange: () => void
  now?: () => number
}
export type Replacements = ReturnType<typeof createReplacements>

const RETRY_AFTER_MS = 60_000
const MOST_TRIES = 5

/** Replaces agents once the user has confirmed it: handover, then the change itself, then the news for everyone. */
export function createReplacements({ store, items, states, send, canWrite, sessionsOf, onChange, now = Date.now }: Deps) {
  const underWay = new Set<string>()
  let isLooking = false
  let looksAgain = false
  const failedAt = new Map<string, number>()
  const listeners = new Set<(event: TowerEvent) => void>()
  const time = () => new Date(now()).toISOString()
  const sessionOf = (id: string) => reachableSession(states().find((s) => s.personId === id))
  const personOf = (id: string): Person | undefined => store.people().find((p) => p.id === id)

  /** True unless it certainly didn't arrive. */
  const tell = async (personId: string, text: string): Promise<boolean> => {
    const session = sessionOf(personId)
    if (session === null) return false
    const id = randomUUID()
    await send({ id, to: [{ personId, session }], text, urgent: false, answers: null })
    return store.outgoingOf(id).every((o) => o.state !== 'failed')
  }
  /** Saved before it is sent, so that nobody gets it twice when EverTower is stopped in between. */
  const tellOnce = (row: ReplacementRow, part: ReplacementPart, text: string) => {
    const key = `${row.id} ${part.person} ${part.part}`
    if (underWay.has(key) || now() - (failedAt.get(key) ?? -Infinity) < RETRY_AFTER_MS) return
    underWay.add(key)
    store.setReplacementAsked(row.id, part.person, time())
    tell(part.person, text).catch((error) => { console.error(error); return false }).then((isTold) => {
      if (isTold) return
      failedAt.set(key, now())
      store.setReplacementAsked(row.id, part.person, null)
    }).finally(() => { underWay.delete(key); look() })
  }

  const state = (): ReplacementState[] => store.replacements().map((r) => ({
    id: r.id, successor: r.successor, at: r.at, stage: r.state as ReplacementState['stage'],
    leaving: r.parts.filter((p) => p.part === 'leaves').map((p) => p.person),
    waiting: r.parts.filter((p) => (r.state === 'handover' ? p.part === 'leaves' && !p.done : p.part !== 'leaves' && p.asked === null && p.tries < MOST_TRIES)).map((p) => p.person),
  }))
  let shown = JSON.stringify(state())
  const show = () => {
    const next = state()
    if (JSON.stringify(next) === shown) return
    shown = JSON.stringify(next)
    listeners.forEach((fn) => fn({ type: 'replacements', replacements: next }))
  }

  const lookAtHandover = (row: ReplacementRow, feed: () => Item[]) => {
    const parts = row.parts.filter((p) => p.part === 'leaves')
    const successor = personOf(row.successor)
    const leaving = parts.map((p) => personOf(p.person)).filter((p) => p !== undefined)
    if (!successor || leaving.length < parts.length || problemOfReplacing(leaving.map((p) => p.id), successor.id, store.people())) return store.setReplacement(row.id, 'cancelled')
    const hasHandedOver = ({ person, asked }: ReplacementPart) => asked !== null && feed().some((i) =>
      i.via === 'message' && i.at >= asked && i.from.type === 'person' && i.from.personId === person && i.to?.type === 'person' && i.to.personId === successor.id)
    const isReady = (p: ReplacementPart) => p.tries < MOST_TRIES && sessionOf(p.person) !== null && canWrite(p.person)
    for (const p of parts.filter((x) => !x.done && hasHandedOver(x))) { store.setReplacementDone(row.id, p.person); p.done = true }
    const asking = parts.filter((p) => !p.done && p.asked === null && isReady(p))
    for (const p of asking) tellOnce(row, p, handoverText(personOf(p.person)!, successor))
    const isAwaited = (p: ReplacementPart) => !p.done && (p.asked !== null ? now() - Date.parse(p.asked) < PATIENCE_MS : isReady(p))
    if (parts.some(isAwaited)) return
    // While they are still in the team, so that it is theirs in the history. Whoever isn't running needs none.
    for (const p of leaving) void tell(p.id, farewellText(successor)).catch((error) => console.error(error))
    store.transaction(() => {
      for (const p of leaving) replaceWith(store, p, successor, time(), sessionsOf(p.id))
      store.setReplacement(row.id, 'news')
    })
    onChange()
  }

  const lookAtNews = (row: ReplacementRow) => {
    const people = store.people()
    const successor = people.find((p) => p.id === row.successor)
    const leavers = row.parts.filter((p) => p.part === 'leaves')
    const leaving = leavers.flatMap((p) => people.find((x) => x.id === p.person) ?? [])
    const open = row.parts.filter((p) => p.part !== 'leaves' && p.asked === null && p.tries < MOST_TRIES && people.some((x) => x.id === p.person && !x.former))
    if (!successor || (open.length === 0 && ![...underWay].some((k) => k.startsWith(row.id)))) return store.setReplacement(row.id, 'done')
    const handedOver = leaving.filter((p) => leavers.some((l) => l.person === p.id && l.done))
    for (const p of open) if (sessionOf(p.person) !== null) tellOnce(row, p, p.part === 'takes over' ? welcomeText(leaving, handedOver) : newsText(leaving, successor))
  }

  /** Looks what comes next. Cheap, so it can be called after every change. */
  function look(): void {
    // Every message that is sent is reported at once, in the middle of a step.
    if (isLooking) { looksAgain = true; return }
    isLooking = true
    try {
      do { looksAgain = false; lookOnce() } while (looksAgain)
    } finally {
      isLooking = false
    }
  }
  function lookOnce(): void {
    let feed: Item[] | null = null
    for (const { id, state: before } of store.replacements()) {
      if (before === 'handover') lookAtHandover(store.replacements().find((r) => r.id === id)!, () => (feed ??= items()))
      const row = store.replacements().find((r) => r.id === id)
      if (row?.state === 'news') lookAtNews(row)
    }
    show()
  }

  return {
    state,
    look,
    subscribe(fn: (event: TowerEvent) => void): () => void { listeners.add(fn); return () => { listeners.delete(fn) } },
    /** Only after the user has confirmed exactly this. Returns why it isn't possible, or null. */
    begin(leaving: string[], successor: string, /** Who was shown as hearing of it. */ told: string[]): string | null {
      const people = store.people()
      const problem = problemOfReplacing(leaving, successor, people)
      if (problem) return problem
      const busy = state().filter((r) => r.stage === 'handover').flatMap((r) => [...r.leaving, r.successor])
      if ([...leaving, successor].some((id) => busy.includes(id))) return 'One of them is being replaced already.'
      const others = toldOf(leaving, successor, people).map((p) => p.id)
      if (others.length !== told.length || !others.every((id) => told.includes(id))) return 'The team has changed in the meantime. Check again who will be told.'
      store.addReplacement({ id: randomUUID(), successor, at: time() }, [...leaving.map((person) => ({ person, part: 'leaves' as const })), { person: successor, part: 'takes over' }, ...others.map((person) => ({ person, part: 'told' as const }))])
      look()
      return null
    },
    /** Possible until the change itself. Returns false when it is too late. */
    cancel(id: string): boolean {
      const row = store.replacements().find((r) => r.id === id)
      const successor = row && personOf(row.successor)
      if (row?.state !== 'handover') return false
      store.setReplacement(id, 'cancelled')
      if (successor) for (const p of row.parts.filter((x) => x.part === 'leaves' && x.asked !== null)) void tell(p.person, cancelledText(successor)).catch((error) => console.error(error))
      show()
      return true
    },
  }
}
