import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import type { Item, Party } from '../shared/types.ts'
import { repoForPath } from './config.ts'
import type { Config } from './config.ts'
import { isDone, parseInbox, start } from './inbox.ts'
import type { InboxNote } from './inbox.ts'
import type { Facts, NoteRow, ReceiptRow, SendRow, SessionRow, Store } from './store.ts'
import { shortUpdate } from './transcript.ts'
import type { RawEvent } from './transcript.ts'

const SAME_MESSAGE_MS = 10 * 60_000
const TOUCH_BEFORE_MS = 10_000
const TOUCH_AFTER_MS = 2_000
const SUBAGENT_ID = /^a[0-9a-f]{16}$/

const time = (iso: string) => new Date(iso).getTime()
const outside = (name: string): Party => ({ type: 'outside', name })
const isPerson = (p: Party) => p.type === 'person'

/** Knows who is behind a session, a session name or a socket address. */
function createDirectory(config: Config, facts: Facts) {
  const sessions = new Map(facts.sessions.map((s) => [s.id, s]))
  const byName = new Map(facts.sessions.flatMap((s) => s.names.map((n) => [n, s] as const)))
  const byAddress = new Map<string, Party>()

  const personIn = (repo: string, role: 'worker' | 'liaison') => config.people.find((p) => p.repo === repo && p.role === role)?.id ?? null
  const personFor = (s: SessionRow | undefined): string | null => {
    const repo = s?.cwd ? repoForPath(config, s.cwd) : null
    return repo && s ? personIn(repo.name, s.agent === repo.liaisonAgent ? 'liaison' : 'worker') : null
  }
  const partyFor = (sessionId: string): Party => {
    const s = sessions.get(sessionId)
    const personId = personFor(s)
    return personId ? { type: 'person', personId } : outside(s?.names.at(-1) ?? s?.cwd?.split('/').at(-1) ?? sessionId)
  }
  const partyNamed = (raw: string): Party | null => {
    const name = raw.replace(/ \[[^\]]+\]$/, '')
    const session = byName.get(name) ?? sessions.get(name)
    if (session) return partyFor(session.id)
    const repo = config.repos.find((r) => r.liaisonAgent === name)
    const liaison = repo && personIn(repo.name, 'liaison')
    return liaison ? { type: 'person', personId: liaison } : null
  }
  return {
    personIn, partyFor,
    personForSession: (id: string) => personFor(sessions.get(id)),
    learnAddress: (address: string, party: Party) => byAddress.set(address, party),
    find: (raw: string): Party | null => partyNamed(raw) ?? byAddress.get(raw) ?? null,
    repoOf: (p: Party) => (p.type === 'person' ? config.people.find((x) => x.id === p.personId)?.repo : undefined),
  }
}
type Directory = ReturnType<typeof createDirectory>

function senderOf(r: ReceiptRow, d: Directory): Party | null {
  return (r.fromName ? d.find(r.fromName) : null) ?? d.find(r.fromAddress)
}

/** Pairs every received copy with the sent one, by message id or else by text, people and time. */
function pairCopies(sends: SendRow[], receipts: ReceiptRow[], d: Directory): Map<ReceiptRow, SendRow> {
  const byMsgId = new Map(sends.filter((s) => s.msgId).map((s) => [s.msgId, s]))
  const pairs = new Map<ReceiptRow, SendRow>()
  const taken = new Set<SendRow>()
  const pair = (r: ReceiptRow, s: SendRow) => { pairs.set(r, s); taken.add(s); d.learnAddress(r.fromAddress, d.partyFor(s.sessionId)) }

  for (const r of receipts) {
    const s = r.msgId ? byMsgId.get(r.msgId) : undefined
    if (s && !taken.has(s)) pair(r, s)
  }
  const agrees = (known: Party | null, actual: Party) => known === null || isDeepStrictEqual(known, actual)
  for (const r of receipts.filter((x) => !pairs.has(x))) {
    const gap = (s: SendRow) => Math.abs(time(r.at) - time(s.at))
    const match = sends
      .filter((s) => !taken.has(s) && s.text.trim() === r.text.trim() && gap(s) <= SAME_MESSAGE_MS
        && agrees(d.find(s.to), d.partyFor(r.sessionId)) && agrees(senderOf(r, d), d.partyFor(s.sessionId)))
      .sort((a, b) => gap(a) - gap(b))[0]
    if (match) pair(r, match)
  }
  return pairs
}

function messageItems(facts: Facts, d: Directory): Item[] {
  const sends = facts.sends.filter((s) => !SUBAGENT_ID.test(s.to) && !facts.subagents.has(`${s.sessionId} ${s.to}`))
  const pairs = pairCopies(sends, facts.receipts, d)
  const received = new Map([...pairs].map(([r, s]) => [s, r]))

  const item = (s: SendRow | undefined, r: ReceiptRow | undefined, from: Party, to: Party): Item | null => {
    if (!isPerson(from) && !isPerson(to)) return null
    const sameRepo = isPerson(from) && isPerson(to) && d.repoOf(from) === d.repoOf(to)
    return {
      id: s?.toolUseId ?? r!.key, kind: sameRepo ? 'within' : 'cross', via: 'message', at: s?.at ?? r!.at, dateOnly: false, from, to,
      text: r?.text ?? s!.text, summary: s?.summary ?? null, delivery: r ? 'confirmed' : s!.ok === false ? 'failed' : 'unconfirmed', edited: false, forYou: null,
    }
  }
  const fromSends = sends.map((s) => {
    const r = received.get(s)
    return item(s, r, d.partyFor(s.sessionId), r ? d.partyFor(r.sessionId) : d.find(s.to) ?? outside(s.to))
  })
  const receiptsOnly = facts.receipts.filter((r) => !pairs.has(r))
    .map((r) => item(undefined, r, senderOf(r, d) ?? outside(r.fromName ?? r.fromAddress), d.partyFor(r.sessionId)))
  return [...fromSends, ...receiptsOnly].filter((i) => i !== null)
}

/** Where a note for the user stands. Without a saved inbox only its own text can tell. */
function forYouState(n: NoteRow, notes: NoteRow[], current: InboxNote[] | null): Item['forYou'] {
  const now = current?.find((c) => c.text === n.text)
  if (now?.section === 'user' || !current) return isDone(n.text) ? 'done' : 'open'
  const newer = notes.slice(notes.indexOf(n) + 1).some((m) => m.repo === n.repo && m.text !== n.text && start(m.text) === start(n.text))
  return !now && newer ? 'replaced' : 'done'
}

function noteItem(n: NoteRow, facts: Facts, d: Directory, current: InboxNote[] | null): Item[] {
  const worker = d.personIn(n.repo, 'worker')
  const liaison = d.personIn(n.repo, 'liaison')
  if (!worker || !liaison) return []
  const writers = new Set(facts.touches
    .filter((t) => time(t.at) >= time(n.at) - TOUCH_BEFORE_MS && time(t.at) <= time(n.at) + TOUCH_AFTER_MS)
    .map((t) => d.personForSession(t.sessionId)))
  const author = writers.has(worker) && !writers.has(liaison) ? worker : liaison
  // A note that moved to "Needs the user" is for the user from then on.
  const isForUser = n.section === 'user' || current?.some((c) => c.section === 'user' && c.text === n.text)
  return [{
    id: n.id, kind: 'within', via: 'note', at: n.at, dateOnly: n.dateOnly, from: { type: 'person', personId: author },
    to: isForUser ? { type: 'you' } : { type: 'person', personId: worker },
    text: n.text, summary: null, delivery: null, edited: n.edited, forYou: isForUser ? forYouState(n, facts.notes, current) : null,
  }]
}

function updateItems(facts: Facts, d: Directory, config: Config): Item[] {
  const previous = new Map<string, string>()
  return facts.recaps.flatMap((r): Item[] => {
    const personId = d.personForSession(r.sessionId)
    if (config.people.find((p) => p.id === personId)?.role !== 'worker' || !personId) return []
    const text = shortUpdate(r.text)
    if (previous.get(personId) === text) return []
    previous.set(personId, text)
    return [{ id: r.recordId, kind: 'update', via: 'recap', at: r.at, dateOnly: false, from: { type: 'person', personId }, to: null, text, summary: null, delivery: null, edited: false, forYou: null }]
  })
}

/** Collects facts and works out what to show. Items are always derived anew, so facts may arrive in any order. */
export function createJoiner(store: Store, config: Config) {
  let shown = new Map<string, Item>()
  let changed = true
  let directory = createDirectory(config, { sessions: [], subagents: new Set(), sends: [], receipts: [], recaps: [], notes: [], touches: [] })

  const derive = (): Item[] => {
    const facts = store.facts()
    const d = createDirectory(config, facts)
    directory = d
    const inboxes = new Map(config.repos.map((r) => {
      const text = store.inboxText(r.name)
      return [r.name, text === null ? null : parseInbox(text)] as const
    }))
    return [...messageItems(facts, d), ...facts.notes.flatMap((n) => noteItem(n, facts, d, inboxes.get(n.repo) ?? null)), ...updateItems(facts, d, config)]
      .sort((a, b) => time(a.at) - time(b.at))
  }
  const save = (e: RawEvent): boolean => {
    switch (e.type) {
      case 'session': return store.addSession(e.sessionId, e)
      case 'subagent': return e.ids.map((id) => store.addSubagent(e.sessionId, id)).includes(true)
      case 'sent': return store.addSend(e)
      case 'sentResult': return store.setSendResult(e.toolUseId, e.ok, e.msgId)
      case 'received': return store.addReceipt({ ...e, key: e.msgId ?? e.recordId })
      case 'recap': return store.addRecap(e)
      case 'inboxTouch': return store.addTouch(e)
    }
  }
  return {
    apply(event: RawEvent): void {
      if (save(event)) changed = true
    },
    applyNote(repo: string, note: InboxNote, seenAt: string, firstRun: boolean): void {
      const id = createHash('sha256').update(`${repo}\n${note.text}`).digest('hex').slice(0, 24)
      const at = firstRun && note.date ? new Date(`${note.date}T00:00:00`).toISOString() : seenAt
      if (store.addNote({ ...note, id, repo, at, dateOnly: firstRun })) changed = true
    },
    /** Call after saving a new inbox text: notes may be finished or moved without a new one. */
    inboxChanged(): void {
      changed = true
    },
    /** Works out the items again and says what is different since the last call. */
    flush(): { changed: Item[]; removed: string[] } {
      if (!changed) return { changed: [], removed: [] }
      const next = new Map(derive().map((i) => [i.id, i]))
      const before = shown
      shown = next
      changed = false
      return {
        changed: [...next.values()].filter((i) => !isDeepStrictEqual(before.get(i.id), i)),
        removed: [...before.keys()].filter((id) => !next.has(id)),
      }
    },
    items: (): Item[] => [...shown.values()],
    /** As of the last flush. */
    personForSession: (sessionId: string): string | null => directory.personForSession(sessionId),
  }
}
