import { asked as askedHere } from '../shared/meeting.ts'
import { withMissed } from './missed.ts'
import { isCatchUp } from '../shared/catchUp.ts'
import { isSameRole } from '../shared/roles.ts'
import { isFromPhone } from '../shared/signal.ts'
import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import type { Item, Outgoing, Party } from '../shared/types.ts'
import { isInProject, piPersonFor, repoForPath } from './config.ts'
import { HELPER_NAME } from './courier.ts'
import type { Config } from './config.ts'
import { memberFor } from './roster.ts'
import { HOLD, holdId } from './outbox.ts'
import type { OwnedSession } from './roster.ts'
import { asksOf, needsApproval } from '../shared/asks.ts'
import { neededIn } from '../shared/needed.ts'
import type { Tool } from '../shared/tools.ts'
import { sentText } from '../shared/broadcast.ts'
import { isReaction } from '../shared/reactions.ts'
import { isDone } from '../shared/labels.ts'
import { parseInbox, start } from './inbox.ts'
import { COPILOT_AGENT } from './copilot.ts'
import { PI_AGENT } from './pi.ts'
import type { InboxNote } from './inbox.ts'
import { INTRODUCE, isSameLetter, LETTER_START } from '../shared/letter.ts'
import type { ClosingRow, Facts, LetterRow, NoteRow, OutgoingRow, ReceiptRow, SendRow, SessionRow, Store } from './store.ts'
import { shortUpdate } from './transcript.ts'
import type { RawEvent } from './transcript.ts'

const SAME_MESSAGE_MS = 10 * 60_000
const TOUCH_BEFORE_MS = 10_000
const TOUCH_AFTER_MS = 2_000
const LONG_AGO = new Date(0).toISOString()
const SUBAGENT_ID = /^a[0-9a-f]{16}$/

const time = (iso: string) => new Date(iso).getTime()
const outside = (name: string): Party => ({ type: 'outside', name })
const isPerson = (p: Party) => p.type === 'person'
const toolFor = (agent: string | null | undefined): Tool => (agent === PI_AGENT ? 'pi' : agent === COPILOT_AGENT ? 'copilot' : 'claude')

/** Knows who is behind a session, a session name or a socket address. */
function createDirectory(config: Config, facts: Facts) {
  const sessions = new Map(facts.sessions.map((s) => [s.id, s]))
  /** Several can have the same name, one after another. */
  const byName = Map.groupBy(facts.sessions.flatMap((s) => s.names.map((name) => ({ name, id: s.id }))), (n) => n.name)
  const byAddress = new Map<string, Party>()

  const byId = new Map(config.people.map((p) => [p.id, p]))
  /** Whoever did someone's work at that time: they themselves, the one before or a successor. */
  const asOf = (id: string, at: string): string => {
    let p = byId.get(id)
    while (p?.tookOver && time(at) < time(p.tookOver.at) && byId.has(p.tookOver.from)) p = byId.get(p.tookOver.from)
    while (p?.former && time(at) >= time(p.former.at) && byId.has(p.former.by)) p = byId.get(p.former.by)
    return p?.id ?? id
  }
  /** Starts with the first of each line, so that a successor also takes the place in the order. */
  const workingIn = (repo: string, role: string, at: string): string | null =>
    config.people.filter((p) => !p.tookOver || !byId.has(p.tookOver.from)).map((p) => byId.get(asOf(p.id, at))!)
      .find((p) => isInProject(p) && p.repo === repo && p.role === role)?.id ?? null
  /** Several can have the same agent. Its name alone then says nothing. */
  const onlyOneWith = (agent: string): string | undefined => {
    const all = config.people.filter((p) => p.agent === agent && !p.candidate)
    const [first, ...others] = all.filter((p) => !p.tookOver || !all.some((x) => x.id === p.tookOver!.from))
    return others.length === 0 ? first?.id : undefined
  }
  const liaisonIn = (repo: string, at: string) => workingIn(repo, 'liaison', at)
  /** The one a liaison writes notes for. */
  const workerIn = (repo: string, at: string) => workingIn(repo, 'worker', at)
  const personFor = (s: SessionRow | undefined): string | null => {
    const owner = s ? config.owners?.[s.id] : undefined
    if (owner !== undefined) return owner
    if (s?.agent === PI_AGENT) return piPersonFor(config, s.id, s.cwd)
    // Without an owner it is nobody's.
    if (s?.agent === COPILOT_AGENT) return null
    const repo = s?.cwd ? repoForPath(config, s.cwd) : null
    return repo && s ? memberFor(config, repo, s.agent)?.id ?? null : null
  }
  const partyFor = (sessionId: string): Party => {
    const s = sessions.get(sessionId)
    // A new session can write before its transcript is there.
    const owner = config.owners?.[sessionId]
    const personId = owner === undefined ? personFor(s) : owner
    return personId ? { type: 'person', personId } : outside(s?.names.at(-1) ?? s?.cwd?.split('/').at(-1) ?? sessionId)
  }
  const partyNamed = (raw: string, at: string): Party | null => {
    // EverTower itself says who it is.
    if (byId.has(raw)) return { type: 'person', personId: asOf(raw, at) }
    const name = raw.replace(/ \[[^\]]+\]$/, '')
    const named = (byName.get(name) ?? (sessions.has(name) ? [{ id: name }] : [])).map((n) => partyFor(n.id))
    const last = named.at(-1)
    // Whoever did the work at that time, if a session of theirs had this name too.
    if (last) return named.find((p) => p.type === 'person' && last.type === 'person' && p.personId === asOf(last.personId, at)) ?? last
    const repo = config.repos.find((r) => r.liaisonAgent === name)
    const personId = (repo && liaisonIn(repo.name, at)) ?? onlyOneWith(name)
    return personId ? { type: 'person', personId: asOf(personId, at) } : null
  }
  return {
    liaisonIn, workerIn, partyFor,
    isKnownSession: (id: string) => sessions.has(id),
    agentOf: (id: string) => sessions.get(id)?.agent ?? null,
    personForSession: (id: string) => {
      const owner = config.owners?.[id]
      return owner === undefined ? personFor(sessions.get(id)) : owner
    },
    toolOf: (id: string): Tool => toolFor(sessions.get(id)?.agent),
    sessionsOf: (person: string): OwnedSession[] => [...sessions.values()].flatMap((s) => (s.cwd && personFor(s) === person ? [{ session: s.id, person, tool: toolFor(s.agent), path: s.cwd }] : [])),
    learnAddress: (address: string, party: Party) => byAddress.set(address, party),
    find: (raw: string, at: string): Party | null => partyNamed(raw, at) ?? byAddress.get(raw) ?? null,
    /** The first one of those who did the same work one after another. */
    originOf: (party: Party): Party => (party.type === 'person' ? { type: 'person', personId: asOf(party.personId, LONG_AGO) } : party),
    isFormer: (party: Party) => party.type === 'person' && byId.get(party.personId)?.former !== undefined,
    isLiaison: (id: string) => config.people.some((p) => p.id === id && p.role === 'liaison'),
    /** They exchange messages with other agents, and what they say at the end of that isn't meant for the user. A worker's is. */
    talksAside: (id: string) => config.people.some((p) => p.id === id && !isSameRole(p.role, 'worker')),
    isWorkerIn: (id: string | null, repo: string) => config.people.some((p) => p.id === id && isInProject(p) && p.repo === repo && p.role === 'worker'),
    /** A candidate's question to a colleague in their conversation, which EverTower brings there. */
    asksColleague: (id: string | null, question: string) => config.people.some((p) => p.id === id && p.candidate) && askedHere(question, config.people.filter((p) => !p.candidate && !p.former)).length > 0,
    isPerson: (id: string) => config.people.some((p) => p.id === id),
    repoOf: (p: Party) => (p.type === 'person' ? config.people.find((x) => x.id === p.personId)?.repo : undefined),
  }
}
type Directory = ReturnType<typeof createDirectory>

function senderOf(r: ReceiptRow, d: Directory): Party | null {
  return (r.fromName ? d.find(r.fromName, r.at) : null) ?? d.find(r.fromAddress, r.at)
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
  const agrees = (known: Party | null, actual: Party) => known === null || isDeepStrictEqual(d.originOf(known), d.originOf(actual))
  for (const r of receipts.filter((x) => !pairs.has(x))) {
    const gap = (s: SendRow) => Math.abs(time(r.at) - time(s.at))
    const match = sends
      .filter((s) => !taken.has(s) && s.text.trim() === r.text.trim() && gap(s) <= SAME_MESSAGE_MS
        && agrees(d.find(s.to, s.at), d.partyFor(r.sessionId)) && agrees(senderOf(r, d), d.partyFor(s.sessionId)))
      .sort((a, b) => gap(a) - gap(b))[0]
    if (match) pair(r, match)
  }
  return pairs
}

/** What EverTower passed on in a conversation with a candidate, by the copy in the session. The answer belongs there too. */
function passedIn({ receipts, meetingLetters }: Facts): Map<ReceiptRow, string> {
  if (meetingLetters.length === 0) return new Map()
  const chats = new Map(meetingLetters.map((l) => [`letter:${l.id}`, l.chat!]))
  return new Map(receipts.flatMap((r) => { const chat = chats.get(r.fromAddress); return chat === undefined ? [] : [[r, chat] as const] }))
}

/** Finds the received copies of the user's own messages. A name alone proves nothing: any session can call itself EverTower. */
function pairReplies({ outgoing, receipts }: Facts, d: Directory): Map<ReceiptRow, OutgoingRow> {
  const pairs = new Map<ReceiptRow, OutgoingRow>()
  const taken = new Set<OutgoingRow>()
  const isSame = (o: OutgoingRow, r: ReceiptRow) => {
    if (o.carrier || o.state === 'waiting') return false
    if (o.msgId || r.msgId === o.id) return (o.msgId ?? o.id) === r.msgId
    // The copy can arrive before the helper has told us the id.
    return (o.state === 'sending' || o.state === 'unknown') && d.personForSession(r.sessionId) === o.to
      && sentText(o).trim() === r.text.trim() && Math.abs(time(r.at) - time(o.at)) <= SAME_MESSAGE_MS
  }
  for (const r of receipts.filter((x) => x.fromName === HELPER_NAME)) {
    const match = outgoing.find((o) => !taken.has(o) && isSame(o, r))
    if (match) { pairs.set(r, match); taken.add(match) }
  }
  return pairs
}

/** Everything its agent has read. What was brought later is read when the message that brought it is. */
function readOf({ outgoing }: Facts, replies: Map<ReceiptRow, OutgoingRow>): Set<OutgoingRow> {
  const own = new Set(replies.values())
  const carriers = new Set([...own].map((o) => o.id))
  return new Set([...own, ...outgoing.filter((o) => o.carrier && carriers.has(o.carrier))])
}

function replyItems(facts: Facts, read: Set<OutgoingRow>, d: Directory): Item[] {
  // A note about a removed message matters to the user only when it didn't arrive.
  const isShown = (o: OutgoingRow) => !o.removedAt && !isCatchUp(o.id) && (!o.removes || (!o.id.startsWith(HOLD) && !read.has(o) && (o.state === 'failed' || o.state === 'unknown')))
  const latest = new Map(facts.outgoing.filter((o) => !o.removes && !o.removedAt).map((o) => [o.to, o]))
  const holds = new Map(facts.outgoing.filter((o) => o.id.startsWith(HOLD)).map((o) => [o.id, o]))
  const editing = (o: OutgoingRow): Outgoing['editing'] => {
    if (o.state === 'failed') return 'unneeded'
    const hold = holds.get(holdId(o, o.editingAt!))
    return !hold || hold.state === 'failed' || hold.state === 'unknown' && !read.has(hold) ? 'untold' : read.has(hold) ? 'read' : hold.state === 'sending' ? 'sending' : 'sent'
  }
  return facts.outgoing.filter((o) => d.isPerson(o.to) && isShown(o)).map((o): Item => {
    const { urgent, answers, audience, chat } = o
    // Once it is read, only a warning about a message that was sent still matters.
    const outgoing = read.has(o) ? { state: 'read' as const, reason: o.state === 'sent' ? o.reason : null } : { state: o.state, reason: o.reason }
    return {
      id: o.id, kind: 'within', via: 'reply', at: o.at, dateOnly: false, from: { type: 'you' }, to: { type: 'person', personId: o.to },
      text: o.text, summary: null, delivery: null, edited: false, forYou: null, outgoing: { ...outgoing, urgent, answers, ...(audience && { audience }), ...(isFromPhone(o.id) && { viaSignal: true as const }), ...(o.replaces && { edited: true as const }), ...((o.editingAt || latest.get(o.to) === o) && o.session && { session: o.session }), ...(o.editingAt ? { editing: editing(o) } : latest.get(o.to) === o && o.state !== 'sending' && { canEdit: true as const }) }, ...(chat && { chat }),
    }
  })
}

/** Whether a message still answers something. A removed one does only when its agent had finished a turn on it before. */
function stillCounts({ closings }: Facts, replies: Map<ReceiptRow, OutgoingRow>): (o: OutgoingRow) => boolean {
  const receiptOf = new Map([...replies].map(([r, o]) => [o, r]))
  return (o) => {
    if (o.removes) return false
    if (!o.removedAt) return true
    const receipt = receiptOf.get(o)
    return receipt !== undefined && closings.some((c) => c.sessionId === receipt.sessionId && time(c.at) > time(receipt.at) && time(c.at) <= time(o.removedAt!))
  }
}

/** A message to several agents at once says nothing about what one of them has asked. */
const isPersonal = (o: Pick<OutgoingRow, 'id' | 'audience' | 'answers' | 'also'>) => !o.also && !isCatchUp(o.id) && !o.id.startsWith(INTRODUCE) && (!o.audience || o.answers !== null)

/** Where the user last wrote to a session before a time: in a conversation, or in the session itself. */
type LastWritten = (sessionId: string, at: string) => { chat?: string | undefined; typedAt?: string }
/** An agent's words belong to the conversation where the user last wrote to that session.
 *  Of someone who introduces the work to a candidate, only the answer does: what they say after it is about their own work. */
function chatsOf(facts: Facts, replies: Map<ReceiptRow, OutgoingRow>): LastWritten {
  const { typed } = facts
  const introducing = new Set(facts.outgoing.filter((o) => o.id.startsWith(INTRODUCE)).map((o) => `${o.chat} ${o.to}`))
  const receiverOf = new Map(facts.meetingLetters.map((l) => [`letter:${l.id}`, l.to]))
  const all = [
    ...[...replies].filter(([, o]) => !o.removes).map(([r, o]) => ({ r, chat: o.chat, to: o.to })),
    ...[...passedIn(facts)].map(([r, chat]) => ({ r, chat, to: receiverOf.get(r.fromAddress)! })),
  ]
  const closed = introducing.size > 0 ? Map.groupBy(facts.closings, (c) => c.sessionId) : new Map<string, Facts['closings']>()
  const hasAnswered = (sessionId: string, from: number, until: number) => (closed.get(sessionId) ?? []).some((c) => time(c.at) > from && time(c.at) < until)
  const written = Map.groupBy(all.map(({ r, chat, to }) => ({ sessionId: r.sessionId, at: time(r.at), chat, isGuest: introducing.has(`${chat} ${to}`) })).toSorted((a, b) => a.at - b.at), (w) => w.sessionId)
  const typedIn = Map.groupBy(typed.toSorted((a, b) => time(a.at) - time(b.at)), (t) => t.sessionId)
  return (sessionId, at) => {
    const last = written.get(sessionId)?.findLast((w) => w.at <= time(at))
    // What the user typed in the console since then belongs to no conversation.
    const typedAt = typedIn.get(sessionId)?.findLast((t) => time(t.at) > (last?.at ?? -Infinity) && time(t.at) <= time(at))?.at
    if (typedAt !== undefined) return { typedAt }
    return { chat: last?.isGuest && hasAnswered(sessionId, last.at, time(at)) ? undefined : last?.chat }
  }
}

/** Whether the user has written to all in the conversation where something was asked, and the agent has replied to that. */
function settledInChat({ closings }: Facts, replies: Map<ReceiptRow, OutgoingRow>, chatAt: ReturnType<typeof chatsOf>): (sessionId: string, at: string) => boolean {
  const shared = [...replies].filter(([, o]) => o.also)
  return (sessionId, at) => {
    const { chat } = chatAt(sessionId, at)
    return chat !== undefined && shared.some(([r, o]) => r.sessionId === sessionId && o.chat === chat && time(r.at) > time(at)
      && closings.some((c) => c.sessionId === sessionId && time(c.at) > time(r.at)))
  }
}

/** An answer of only emoji belongs to the last message its session had read. */
function withReactions(items: Item[], { sends }: Facts, replies: Map<ReceiptRow, OutgoingRow>): Item[] {
  const sessionOf = new Map(sends.map((s) => [s.toolUseId, s.sessionId]))
  const receipts = [...replies].filter(([, o]) => !o.removes).map(([r, o]) => ({ sessionId: r.sessionId, at: time(r.at), message: o }))
  return items.map((i) => {
    if (i.to?.type !== 'you' || i.from.type !== 'person' || !isReaction(i.text)) return i
    const sessionId = i.sessionId ?? sessionOf.get(i.id)
    const last = receipts.filter((r) => r.sessionId === sessionId && r.at <= time(i.at)).toSorted((a, b) => a.at - b.at).at(-1)?.message
    return { ...i, forYou: null, ...(last && !last.removedAt && { reactsTo: last.id }) }
  })
}

/** Marks who has written to the user since reading a message that everyone has to answer. */
function withReplied(items: Item[], replies: Map<ReceiptRow, OutgoingRow>): Item[] {
  const readAt = new Map([...replies].map(([r, o]) => [o.id, { sessionId: r.sessionId, at: time(r.at) }]))
  const hasReplied = ({ id, to }: Item) => {
    const read = readAt.get(id)
    return read !== undefined && items.some((i) => i.to?.type === 'you' && isDeepStrictEqual(i.from, to) && time(i.at) > read.at && (i.kind !== 'closing' || i.sessionId === read.sessionId))
  }
  return items.map((i) => (i.outgoing?.audience === 'all' ? { ...i, outgoing: { ...i.outgoing, replied: hasReplied(i) } } : i))
}

/**
 * Whether what an agent says at this time is for the user. A liaison never contacts the user first, so only its direct reply is:
 * the user has written since its last turn ended. Everything after that is about other agents.
 * Someone who can't send messages answers another agent with a reply, which isn't for the user either.
 * But when the user had them ask someone, what they say to the answer is the result the user waits for.
 */
function speaksToYou(facts: Facts, replies: Map<ReceiptRow, OutgoingRow>, d: Directory): (sessionId: string, at: string) => boolean {
  const { closings, typed, sends } = facts
  const passed = passedIn(facts)
  const receipts = facts.receipts.filter((r) => !passed.has(r))
  const timesOf = (rows: { sessionId: string; at: string }[]) => new Map([...Map.groupBy(rows, (r) => r.sessionId)].map(([id, own]) => [id, own.map((r) => time(r.at)).toSorted((a, b) => a - b)]))
  const written = timesOf([...typed, ...replies.keys(), ...passed.keys()])
  const ended = timesOf(closings)
  const fromAgents = timesOf(receipts.filter((r) => !replies.has(r) && r.fromName !== HELPER_NAME))
  const lastEnd = (sessionId: string, at: string) => ended.get(sessionId)?.findLast((t) => t < time(at)) ?? -Infinity
  const isInTurnAt = (times: number[] | undefined, sessionId: string, at: string) => (times ?? []).some((t) => t > lastEnd(sessionId, at) && t <= time(at))
  const asked = Map.groupBy(sends.filter((s) => isInTurnAt(written.get(s.sessionId), s.sessionId, s.at)), (s) => s.sessionId)
  const isFrom = (r: ReceiptRow, s: SendRow) => { const [a, b] = [senderOf(r, d), d.find(s.to, s.at)]; return a !== null && b !== null && isPerson(a) && isDeepStrictEqual(d.originOf(a), d.originOf(b)) }
  const fromOthers = Map.groupBy(receipts.filter((r) => !replies.has(r) && r.fromName !== HELPER_NAME), (r) => r.sessionId)
  /** The first answer to each question. */
  const results = timesOf([...asked].flatMap(([id, questions]) => questions.flatMap((s) => (fromOthers.get(id) ?? []).filter((r) => time(r.at) > time(s.at) && isFrom(r, s)).toSorted((a, b) => time(a.at) - time(b.at)).slice(0, 1))))
  return (sessionId, at) => {
    const personId = d.personForSession(sessionId)
    if (personId === null || !(d.isLiaison(personId) || d.talksAside(personId))) return true
    const isInTurn = (times?: number[]) => isInTurnAt(times, sessionId, at)
    return isInTurn(written.get(sessionId)) || isInTurn(results.get(sessionId)) || (!d.isLiaison(personId) && !isInTurn(fromAgents.get(sessionId)))
  }
}

/** Agents answer whoever wrote to them. The helper is gone by then, but the answer is meant for the user. */
function answersToYou({ sends }: Facts, replies: Map<ReceiptRow, OutgoingRow>, isToYou: ReturnType<typeof speaksToYou>): Set<SendRow> {
  const bySession = Map.groupBy(replies.keys(), (r) => r.sessionId)
  return new Set(sends.filter((s) => isToYou(s.sessionId, s.at) && bySession.get(s.sessionId)?.some((r) =>
    time(r.at) <= time(s.at) && (s.to === r.fromAddress || s.to.replace(/ \[[^\]]+\]$/, '') === HELPER_NAME))))
}

interface Chats { chatAt: ReturnType<typeof chatsOf>; isSettled: ReturnType<typeof settledInChat> }

function answerItems(settling: OutgoingRow[], answers: Set<SendRow>, d: Directory, { chatAt, isSettled }: Chats): Item[] {
  const sorted = [...answers].filter((s) => d.personForSession(s.sessionId) !== null)
  return sorted.map((s, index): Item => {
    const from = d.partyFor(s.sessionId)
    const isAfter = (at: string) => time(at) > time(s.at)
    const { chat } = chatAt(s.sessionId, s.at)
    const isFinished = isSettled(s.sessionId, s.at) || sorted.slice(index + 1).some((x) => isDeepStrictEqual(d.partyFor(x.sessionId), from))
      || settling.some((o) => from.type === 'person' && o.to === from.personId && (o.answers === s.toolUseId || (isPersonal(o) && isAfter(o.at))))
    return {
      id: s.toolUseId, kind: 'within', via: 'message', at: s.at, dateOnly: false, from, to: { type: 'you' },
      text: s.text, summary: s.summary, delivery: 'confirmed', edited: false, forYou: isFinished ? 'done' : 'open', outgoing: null, ...(chat && { chat }),
    }
  })
}

function messageItems(facts: Facts, d: Directory): Item[] {
  const sends = facts.sends.filter((s) => !SUBAGENT_ID.test(s.to) && !facts.subagents.has(`${s.sessionId} ${s.to}`))
  // Said in a conversation with a candidate, and shown there already.
  const passed = passedIn(facts)
  const receipts = facts.receipts.filter((r) => !passed.has(r))
  const pairs = pairCopies(sends, receipts, d)
  const received = new Map([...pairs].map(([r, s]) => [s, r]))

  const item = (s: SendRow | undefined, r: ReceiptRow | undefined, from: Party, to: Party): Item | null => {
    if (!isPerson(from) && !isPerson(to)) return null
    const sameRepo = isPerson(from) && isPerson(to) && d.repoOf(from) === d.repoOf(to)
    return {
      id: s?.toolUseId ?? r!.key, kind: sameRepo ? 'within' : 'cross', via: 'message', at: s?.at ?? r!.at, dateOnly: false, from, to,
      text: r?.text ?? s!.text, summary: s?.summary ?? null, delivery: r ? 'confirmed' : s!.ok === false ? 'failed' : 'unconfirmed', edited: false, forYou: null, outgoing: null,
    }
  }
  const fromSends = sends.map((s) => {
    const r = received.get(s)
    return item(s, r, d.partyFor(s.sessionId), r ? d.partyFor(r.sessionId) : d.find(s.to, s.at) ?? outside(s.to))
  })
  const receiptsOnly = receipts.filter((r) => !pairs.has(r))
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

function noteItem(n: NoteRow, facts: Facts, settling: OutgoingRow[], d: Directory, current: InboxNote[] | null, lastWrittenTo: LastWrittenTo): Item[] {
  const worker = d.workerIn(n.repo, n.at)
  const liaison = d.liaisonIn(n.repo, n.at)
  if (!liaison) return []
  const writers = new Set(facts.touches
    .filter((t) => time(t.at) >= time(n.at) - TOUCH_BEFORE_MS && time(t.at) <= time(n.at) + TOUCH_AFTER_MS)
    .map((t) => d.personForSession(t.sessionId)))
  // There may be more than one worker.
  const writer = worker && writers.has(worker) ? worker : [...writers].find((w) => d.isWorkerIn(w, n.repo))
  const author = writer && !writers.has(liaison) ? writer : liaison
  const isAnswered = settling.some((o) => o.answers === n.id && o.to === author)
  const state = () => {
    const found = forYouState(n, facts.notes, current)
    // Of an old note only the day is known. What was written on that day may have come before it.
    return found === 'open' && lastWrittenTo(author) > time(n.at) + (n.dateOnly ? DAY_MS : 0) ? 'done' : found
  }
  // A note that moved to "Needs the user" is for the user from then on. A liaison's goes to its worker, who asks the user.
  const isForUser = (author !== liaison || !worker) && (n.section === 'user' || current?.some((c) => c.section === 'user' && c.text === n.text))
  const reader = author !== liaison ? liaison : worker
  if (!isForUser && !reader) return []
  return [{
    id: n.id, kind: 'within', via: 'note', at: n.at, dateOnly: n.dateOnly, from: { type: 'person', personId: author },
    to: isForUser ? { type: 'you' } : { type: 'person', personId: reader! },
    text: n.text, summary: null, delivery: null, edited: n.edited, isInfo: n.section === 'info' && !isForUser, forYou: isForUser ? (isAnswered ? 'done' : state()) : null, outgoing: null,
  }]
}

function updateItems(facts: Facts, d: Directory, config: Config): Item[] {
  const previous = new Map<string, string>()
  return facts.recaps.flatMap((r): Item[] => {
    const personId = d.personForSession(r.sessionId)
    if (!personId || config.people.find((p) => p.id === personId)?.role === 'liaison') return []
    const text = shortUpdate(r.text)
    if (previous.get(personId) === text) return []
    previous.set(personId, text)
    return [{ id: r.recordId, kind: 'update', via: 'recap', at: r.at, dateOnly: false, from: { type: 'person', personId }, to: null, text, summary: null, delivery: null, edited: false, forYou: null, outgoing: null }]
  })
}

const otherTool = (tool: Tool) => (tool === 'claude' ? {} : { tool })

const DAY_MS = 24 * 60 * 60 * 1000
/** When the user last wrote to an agent, in any of its sessions but the given one. */
type LastWrittenTo = (personId: string, exceptSession?: string) => number
function writtenTo({ typed }: Facts, replies: Map<ReceiptRow, OutgoingRow>, d: Directory): LastWrittenTo {
  const all = [...typed, ...[...replies].filter(([, o]) => isPersonal(o) && !o.removes).map(([r]) => r)]
  const last = new Map([...Map.groupBy(all, (r) => r.sessionId)].map(([id, own]) => [id, { personId: d.personForSession(id), at: Math.max(...own.map((r) => time(r.at))) }]))
  return (personId, exceptSession) => Math.max(-Infinity, ...[...last].filter(([id, l]) => l.personId === personId && id !== exceptSession).map(([, l]) => l.at))
}

/** What agents write to the user in their consoles. A question waits until the user reacts there or here, or the same session asks again. */
function closingItems(facts: Facts, settling: OutgoingRow[], replies: Map<ReceiptRow, OutgoingRow>, d: Directory, speaks: ReturnType<typeof speaksToYou>, { chatAt, isSettled }: Chats, lastWrittenTo: LastWrittenTo): Item[] {
  // Every turn ends with one, also when only another agent wrote. A liaison's are then for nobody.
  const isToYou = (c: ClosingRow) => speaks(c.sessionId, c.at)
  const lastIn = (all: { sessionId: string; at: string }[]) => {
    const last = new Map([...Map.groupBy(all, (r) => r.sessionId)].map(([id, own]) => [id, Math.max(...own.map((r) => time(r.at)))]))
    return (c: ClosingRow) => last.get(c.sessionId) ?? 0
  }
  const lastTyped = lastIn(facts.typed)
  const lastFromHere = lastIn([...replies].filter(([, o]) => isPersonal(o)).map(([r]) => r))
  const lastClosing = lastIn(facts.closings)
  const asking = facts.closings.filter((c) => (asksOf(c.text).some((ask) => !d.asksColleague(d.personForSession(c.sessionId), ask)) || neededIn(c.text).length > 0) && isToYou(c))
  const newestQuestion = new Map(asking.map((c) => [c.sessionId, c]))
  const answered = new Set(settling.map((o) => o.answers))
  const stateOf = (c: ClosingRow): Item['forYou'] => {
    if (lastTyped(c) > time(c.at) || isSettled(c.sessionId, c.at)) return 'done'
    // The user has gone on with this agent elsewhere, so nothing waits here any more. It approves nothing.
    const personId = d.personForSession(c.sessionId)
    if (personId && lastWrittenTo(personId, c.sessionId) > time(c.at)) return 'done'
    // An answer from here approves nothing. Without one in the console, the agent's next reply says what is still open.
    const isEnough = lastClosing(c) > time(c.at) || !needsApproval(c.text)
    if ((answered.has(c.recordId) || lastFromHere(c) > time(c.at)) && isEnough) return 'done'
    return newestQuestion.get(c.sessionId) === c ? 'open' : 'replaced'
  }
  const isAsking = new Set(asking)
  return facts.closings.flatMap((c): Item[] => {
    const personId = d.personForSession(c.sessionId)
    if (!personId) return []
    const { chat, typedAt } = isToYou(c) ? chatAt(c.sessionId, c.at) : {}
    return [{
      id: c.recordId, kind: 'closing', via: 'closing', at: c.at, dateOnly: false, from: { type: 'person', personId }, to: isToYou(c) ? { type: 'you' } : null, sessionId: c.sessionId, ...otherTool(d.toolOf(c.sessionId)),
      text: c.text, summary: null, delivery: null, edited: false, forYou: isAsking.has(c) ? stateOf(c) : null, outgoing: null, ...(chat && { chat }), ...(typedAt && { typedAt }),
    }]
  })
}

export interface LastSession { sessionId: string; name: string; lastUsed: string; cwd: string }

/** The session each person last talked in, for each tool, with the user or another agent. Sessions without a word to anyone don't count, and neither do those that a copy has replaced. */
function lastSessions(facts: Facts, d: Directory, retired: ReadonlySet<string>): Map<string, LastSession> {
  const talked = new Set([...facts.closings, ...facts.typed].map((r) => r.sessionId))
  const used = new Map<string, string>()
  for (const { sessionId, at } of [...facts.closings, ...facts.typed, ...facts.receipts]) {
    if (time(at) > time(used.get(sessionId) ?? at) || !used.has(sessionId)) used.set(sessionId, at)
  }
  const last = new Map<string, LastSession>()
  for (const { id, cwd, names } of facts.sessions) {
    const personId = d.personForSession(id)
    const lastUsed = used.get(id)
    if (!personId || !lastUsed || !cwd || !talked.has(id) || retired.has(id)) continue
    const key = `${d.toolOf(id)} ${personId}`
    const before = last.get(key)
    if (!before || time(lastUsed) > time(before.lastUsed)) last.set(key, { sessionId: id, name: names.at(-1) ?? id, lastUsed, cwd })
  }
  return last
}

/** Commands contain a note's text with other line breaks and quotes than the inbox does. */
const simplify = (text: string) => text.replaceAll('\\', '').replace(/\s+/g, ' ')

/** Collects facts and works out what to show. Items are always derived anew, so facts may arrive in any order. */
export function createJoiner(store: Store) {
  let shown = new Map<string, Item>()
  let changed = true
  /** What agents wrote into inboxes since EverTower started. Only needed to date the notes of the first run, so it isn't saved. */
  let written: { at: string; text: string }[] = []
  let sleepers = new Map<string, LastSession>()
  let directory = createDirectory(store.config(), { sessions: [], subagents: new Set(), sends: [], receipts: [], recaps: [], notes: [], touches: [], closings: [], typed: [], outgoing: [], meetingLetters: [] })

  const derive = (): Item[] => {
    const config = store.config()
    const facts = store.facts()
    const d = createDirectory(config, facts)
    directory = d
    sleepers = lastSessions(facts, d, store.retired())
    const inboxes = new Map(config.repos.map((r) => {
      const text = store.inboxText(r.name)
      return [r.name, text === null ? null : parseInbox(text)] as const
    }))
    const replies = pairReplies(facts, d)
    const speaks = speaksToYou(facts, replies, d)
    const answers = answersToYou(facts, replies, speaks)
    // A message that didn't reach its agent settles nothing.
    const read = readOf(facts, replies)
    const counts = stillCounts(facts, replies)
    const settling = facts.outgoing.filter((o) => counts(o) && (read.has(o) || o.state === 'sending' || o.state === 'sent'))
    const answering = new Map([...replies].filter(([, o]) => counts(o)))
    const chatAt = chatsOf(facts, replies)
    const lastWrittenTo = writtenTo(facts, answering, d)
    const chats = { chatAt, isSettled: settledInChat(facts, answering, chatAt) }
    const others = { ...facts, receipts: facts.receipts.filter((r) => !replies.has(r)), sends: facts.sends.filter((s) => !answers.has(s)) }
    const asides = store.asides()
    const hidden = store.hidden()
    // Nobody is left who could take the answer. A note stays: it is in the project, for whoever works there now.
    const withoutFormer = (i: Item): Item => (i.forYou === 'open' && i.via !== 'note' && d.isFormer(i.from) ? { ...i, forYou: 'done' } : i)
    const putAside = (i: Item): Item => (i.forYou === 'open' && asides.has(i.id) ? { ...i, forYou: 'done', aside: true } : i)
    const items = withReactions(withReplied([...messageItems(others, d), ...replyItems(facts, read, d), ...answerItems(settling, answers, d, chats), ...facts.notes.flatMap((n) => noteItem(n, facts, settling, d, inboxes.get(n.repo) ?? null, lastWrittenTo)), ...updateItems(facts, d, config), ...closingItems(facts, settling, answering, d, speaks, chats, lastWrittenTo)], replies), facts, replies).filter((i) => !hidden.has(i.id)).map(withoutFormer).map(putAside)
      .sort((a, b) => time(a.at) - time(b.at))
    const results = store.results()
    return withMissed(items, store.people(), facts, store.meetingLetters()).map((i) => (results.has(i.id) ? { ...i, saved: results.get(i.id)! } : i))
  }
  const writtenAt = (note: InboxNote): string | undefined => {
    const text = simplify(start(note.text)).trim()
    return text === '' ? undefined : written.filter((w) => w.text.includes(text)).map((w) => w.at).toSorted()[0]
  }
  /** Copies in pi have no sender or id. The text tells which of the user's messages it is; everything else was typed there. Copilot keeps the id. */
  /** A copy of a message from another agent. It is saved as from its sender, without what EverTower wrote around it. */
  const saveLetter = (letter: LetterRow, { key, sessionId, at }: Pick<ReceiptRow, 'key' | 'sessionId' | 'at'>): boolean =>
    store.addReceipt({ key, sessionId, at, msgId: letter.id, fromAddress: `letter:${letter.id}`, fromName: letter.from, text: letter.text })
  /** The helper for Claude Code sometimes changes a character. The first line then still says whose it is. */
  const letterWith = (text: string): LetterRow | undefined => {
    if (!text.trimStart().startsWith(LETTER_START)) return undefined
    const unread = store.unreadLetters().filter((l) => l.sent !== null)
    return unread.find((l) => l.sent!.trim() === text.trim()) ?? unread.find((l) => isSameLetter(text, l.sent!))
  }
  const savePrompt = (e: Extract<RawEvent, { type: 'piPrompt' | 'copilotPrompt' }>): boolean => {
    const { sessionId, recordId, personId, at, text } = e
    const letter = e.type === 'copilotPrompt' ? (e.outgoingId ? store.letter(e.outgoingId) : undefined) : letterWith(text)
    if (letter) return saveLetter(letter, { key: recordId, sessionId, at })
    const isSame = (o: OutgoingRow) => (e.type === 'copilotPrompt' ? o.id === e.outgoingId : sentText(o).trim() === text.trim())
    const message = store.unreadOutgoing(personId).find(isSame)
    const isRead = message !== undefined && store.addReceipt({ key: recordId, sessionId, at, msgId: message.id, fromAddress: e.type === 'piPrompt' ? PI_AGENT : COPILOT_AGENT, fromName: HELPER_NAME, text })
    const isTyped = (!message || (isPersonal(message) && !message.removes)) && store.addTyped({ sessionId, at })
    return isTyped || isRead
  }
  /** Steps are no message, so the messages stay as they are. */
  let tookSteps = false
  const save = (e: RawEvent): boolean => {
    switch (e.type) {
      case 'session': return store.addSession(e.sessionId, e)
      case 'subagent': return e.ids.map((id) => store.addSubagent(e.sessionId, id)).includes(true)
      case 'helper': return store.addHelperRun(e)
      case 'change': return store.addChange(e)
      case 'steps':
        tookSteps = store.addSteps(e) || tookSteps
        return false
      case 'sent': return store.addSend(e)
      case 'sentResult':
        if (!e.ok) store.dropHelperRun(e.toolUseId)
        return store.setSendResult(e.toolUseId, e.ok, e.msgId)
      case 'received': {
        const key = e.msgId ?? e.recordId
        const letter = e.fromName === HELPER_NAME ? letterWith(e.text) : undefined
        return letter ? saveLetter(letter, { ...e, key }) : store.addReceipt({ ...e, key })
      }
      case 'recap': return store.addRecap(e)
      case 'closing': return store.addClosing(e)
      case 'typed': return store.addTyped(e)
      case 'piPrompt':
      case 'copilotPrompt': return savePrompt(e)
      case 'inboxTouch':
        if (e.written) written = [...written, { at: e.at, text: simplify(e.written) }]
        return store.addTouch(e)
    }
  }
  return {
    /** Whether an agent has written down steps since the last time this was asked. */
    takeSteps(): boolean { const took = tookSteps; tookSteps = false; return took },
    apply(event: RawEvent): void {
      if (save(event)) changed = true
    },
    applyNote(repo: string, note: InboxNote, seenAt: string, firstRun: boolean): void {
      const id = createHash('sha256').update(`${repo}\n${note.text}`).digest('hex').slice(0, 24)
      const known = firstRun ? writtenAt(note) : seenAt
      const at = known ?? (note.date ? new Date(`${note.date}T00:00:00`).toISOString() : seenAt)
      if (store.addNote({ ...note, id, repo, at, dateOnly: known === undefined })) changed = true
    },
    /** Call after saving a new inbox text: notes may be finished or moved without a new one. */
    inboxChanged(): void {
      changed = true
    },
    /** Call after saving a message from the user, putting one aside, or adding or removing someone. */
    outgoingChanged(): void {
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
    lastSession: (personId: string, tool: Tool): LastSession | null => sleepers.get(`${tool} ${personId}`) ?? null,
    /** Every known session of someone, in both tools. */
    sessionsOf: (personId: string): OwnedSession[] => directory.sessionsOf(personId),
    isKnownSession: (sessionId: string): boolean => directory.isKnownSession(sessionId),
    /** The agent a known session was started with. */
    agentOf: (sessionId: string): string | null => directory.agentOf(sessionId),
    personForSession: (sessionId: string): string | null => directory.personForSession(sessionId),
  }
}
