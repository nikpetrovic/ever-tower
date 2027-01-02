import { join } from 'node:path'
import type { PersonState } from '../shared/types.ts'
import type { Courier, SendOutcome } from './courier.ts'
import { introductionFor } from './introduction.ts'
import { connectionsText } from './groups.ts'
import { tasksFor } from './queue.ts'
import type { PersonOf } from './queue.ts'
import type { Workflows } from './workflows.ts'
import { alsoSaid } from '../shared/meeting.ts'
import { holdText, removalText, resumeText, sentText, startOf } from '../shared/broadcast.ts'
import { hasSignal, isFromPhone } from '../shared/signal.ts'
import type { Conversation, Outgoing } from '../shared/types.ts'
import { TOOL_NAMES } from '../shared/tools.ts'
import type { PiLink, PiMessage } from './piLink.ts'
import type { OutgoingRow, Store } from './store.ts'
import type { Woken } from './wake.ts'
import { folderOfProject } from './projectFolders.ts'

export interface Receiver { personId: string; /** Name of the session that gets the message. */ session: string; /** ID of the closed session to wake for it. */ wake?: string }
/** `id` is made by the page, so that a repeated request can't send the message again. */
export interface NewMessage { id: string; to: Receiver[]; text: string; urgent: boolean; answers: string | null; audience?: Outgoing['audience'] | null; /** The conversation it is written in. */ chat?: string; /** The message that this one is a new version of. */ replaces?: string; /** Members of the conversation who can't be reached now. They get it when they are back. */ waits?: string[] }
/** Several messages in one, for someone who couldn't be reached before. */
export interface Carried { id: string; to: Receiver; chat: Conversation; text: string; rows: OutgoingRow[]; /** It has words of other agents, so pi only lets its agent read and answer. */ limited?: boolean }

/** Notes that ask an agent to wait begin with this. */
export const HOLD = 'hold-'
/** Every edit has its own note. */
export const holdId = ({ id }: Pick<OutgoingRow, 'id'>, editingAt: string): string => `${HOLD}${editingAt}-${id}`

interface Deps { store: Store
  /** What was said in a conversation with a candidate that someone there hasn't seen. */
  saidIn?: (chat: string, person: string, onlyYours: boolean) => { text: string; items: string[] } | null
  /** Whose session it is. */
  personOf?: PersonOf; workflows?: Pick<Workflows, 'textFor' | 'dueFor'>; /** For the reports of auditors, with a folder for each project. */ reportsDir?: string; /** For results that the whole team can read. */ resultsDir?: string; courier: Courier; /** For people who work in pi. */ pi?: Pick<PiLink, 'send'>; copilot?: Pick<PiLink, 'send'>; states: () => PersonState[]; /** Opens a closed session again. */ wake?: (sessionId: string) => Promise<Woken>; /** Someone's session is just being replaced. */ isBusy?: (personId: string) => boolean; /** Whether something keeps an agent from writing to the others. */ cantWrite?: (personId: string) => boolean; /** Whether the user has connected their phone. */ hasPhone?: () => boolean; onChange: () => void }
export type Outbox = ReturnType<typeof createOutbox>

/** Long sessions forget what they were told. */
const REPEAT_AFTER_MS = 24 * 60 * 60 * 1000

const list = new Intl.ListFormat('en')

const CHANGED = 'The helper changed something while sending. Check in the agent’s terminal what arrived.'

/** The user has to change something before the message can be sent. The server answers with this status. */
class MessageRefused extends Error {
  readonly statusCode: number
  constructor(message: string, statusCode = 409) {
    super(message)
    this.statusCode = statusCode
  }
}

function resultOf(outcome: SendOutcome): Pick<OutgoingRow, 'state' | 'reason' | 'msgId'> {
  if (outcome.ok) return { state: 'sent', reason: outcome.exact ? null : CHANGED, msgId: outcome.msgId }
  return { state: outcome.unknown ? 'unknown' : 'failed', reason: outcome.reason, msgId: null }
}

/** Sends the user's messages, one helper per receiver. */
export function createOutbox({ store, saidIn = () => null, personOf, workflows, reportsDir, resultsDir, courier, pi, copilot, states, wake, isBusy = () => false, cantWrite = () => false, hasPhone = () => false, onChange }: Deps) {
  store.forgetSending()

  const checkReceiver = ({ personId, session, wake: sleeper }: Receiver) => {
    const state = states().find((s) => s.personId === personId)
    const sessions = state?.sessions ?? []
    if (isBusy(personId)) throw new MessageRefused('This candidate is just being employed or ended. Try again in a moment.')
    if (state?.lost) throw new MessageRefused(state.lost.reason)
    if (state?.roleProblem) throw new MessageRefused(`${store.people().find((p) => p.id === personId)?.name ?? personId} doesn’t have the right role at the moment. ${state.roleProblem.reason}`)
    // It may have been opened since the page was drawn; the waker looks again.
    if (wake && sleeper && (state?.asleep?.sessionId === sleeper || state?.consoles?.some((c) => c.sessionId === sleeper))) return
    const count = sessions.filter((s) => s === session).length
    const name = store.people().find((p) => p.id === personId)?.name ?? personId
    if (count === 0) throw new MessageRefused(`${name} is not running.`)
    if (count > 1) throw new MessageRefused(`Two sessions of ${name} share the name “${session}”. Rename one with /rename and send again.`)
  }
  const sessionKey = (personId: string, session: string) =>
    states().find((s) => s.personId === personId)?.consoles?.find((c) => c.name === session)?.sessionId ?? `${personId} ${session}`
  /** Who the agent is and who else is there, unless its session knows already. An urgent message carries nothing else. */
  /** The project of someone who works from another folder. */
  const folderOutside = (id: string): string | undefined => {
    const { people, repos } = store.config()
    const person = people.find((p) => p.id === id && p.worksFrom)
    return person && repos.find((r) => r.name === person.repo)?.path
  }
  const introFor = ({ personId, session, wake: sleeper }: Receiver, urgent: boolean, at: string): string | undefined => {
    const people = store.people()
    const person = people.find((p) => p.id === personId)
    if (urgent || !person) return undefined
    const text = introductionFor(person, people, person.covers ? person.covers.map((c) => `${c}: ${folderOfProject(store, c) ?? 'its folder is unknown'}`).join('\n') : folderOutside(person.id), reportsDir && join(reportsDir, person.repo), workflows?.textFor(person), connectionsText(store, person), !cantWrite(person.id), hasPhone(), resultsDir)
    const known = store.introduction(sleeper ?? sessionKey(personId, session))
    return known?.text === text && Date.parse(at) - Date.parse(known.at) < REPEAT_AFTER_MS ? undefined : text
  }
  /** Which helpers are due, for the one who leads the workflow. */
  const dueFor = ({ personId }: Receiver, urgent: boolean): string | undefined => {
    const person = urgent ? undefined : store.people().find((p) => p.id === personId)
    return person && (tasksFor(store, person, personOf) ?? workflows?.dueFor(person))
  }
  /** Only when the conversation still exists and nobody else gets the message. */
  const chatFor = ({ chat, to, audience }: NewMessage): Conversation | undefined => {
    const found = store.conversations().find((c) => c.id === chat)
    return !audience && Array.isArray(found?.members) && to.every((r) => found.members.includes(r.personId)) ? found : undefined
  }
  const othersIn = (to: Receiver[], personId: string): string =>
    list.format(to.filter((r) => r.personId !== personId).map((r) => store.people().find((p) => p.id === r.personId)?.name ?? r.personId))
  /** Pi and Copilot keep a normal message until all work is done. A note to wait can't: unless the message itself still waits there, before it. */
  const isUrgentHold = ({ id, removes }: OutgoingRow): boolean => {
    const held = id.startsWith(HOLD) && removes ? store.outgoingOf(removes)[0] : undefined
    return held !== undefined && store.readerOf(held) !== undefined
  }
  const pass = (row: OutgoingRow, session: string, limited: boolean): Promise<SendOutcome> => passText(row.to, session, { id: row.id, text: sentText(row), urgent: row.urgent || isUrgentHold(row), ...(limited && { colleague: true as const }) })
  /** Whether the words of other agents may come along with a message of the user. pi asks nobody before it acts, so there only with the limit for messages of agents. */
  const hearsOthers = ({ personId, session }: Receiver): 'yes' | 'limited' | 'no' => {
    const person = store.people().find((p) => p.id === personId)
    const console = states().find((s) => s.personId === personId)?.consoles?.find((c) => c.name === session)
    if (store.isMailPaused()) return 'no'
    return person?.candidate === true || (console ?? person)?.tool !== 'pi' ? 'yes' : 'limited'
  }
  /** What EverTower itself brings to a session goes one after another, so that nothing overtakes the limit that comes with an agent's words. */
  const bringing = new Map<string, Promise<unknown>>()
  const alone = <T>({ personId, session }: Receiver, work: () => Promise<T>): Promise<T> => {
    const key = sessionKey(personId, session)
    const turn = (bringing.get(key) ?? Promise.resolve()).then(work, work)
    bringing.set(key, turn)
    const end = () => { if (bringing.get(key) === turn) bringing.delete(key) }
    turn.then(end, end)
    return turn
  }
  const passText = async (to: string, session: string, message: PiMessage): Promise<SendOutcome> => {
    // The session decides, not the person: an older one may be in another tool.
    const console = states().find((s) => s.personId === to)?.consoles?.find((c) => c.name === session)
    const { tool } = console ?? store.people().find((p) => p.id === to) ?? {}
    if (!tool) return courier(session, message.text)
    const link = { pi, copilot }[tool]
    const sessionId = console?.sessionId
    if (!link || !sessionId) return { ok: false, reason: `This ${TOOL_NAMES[tool]} session is no longer open.`, unknown: false }
    if (tool !== 'pi' || !message.colleague) return link.send(sessionId, message)
    // Saved before it is sent: only what the user writes after that lifts the limit.
    const before = store.limitedAt(sessionId)
    store.setLimited(sessionId, new Date().toISOString())
    const outcome = await link.send(sessionId, message)
    if (!outcome.ok && !outcome.unknown) store.setLimited(sessionId, before)
    return outcome
  }
  const open = async (row: OutgoingRow, sleeper: string): Promise<Woken> => {
    const woken = await wake!(sleeper)
    if (woken.ok && woken.name !== row.session) store.setOutgoingSession(row.id, woken.name)
    return woken
  }
  const deliver = async (row: OutgoingRow, to: Omit<Receiver, 'personId'>, /** What it says besides, by its items. */ said: string[] = [], limited = false) => {
    const woken: Woken = to.wake ? await open(row, to.wake) : { ok: true, name: to.session }
    const outcome = !woken.ok ? { ...woken, unknown: false } : await pass(row, woken.name, limited).catch((error: Error): SendOutcome => ({ ok: false, reason: error.message, unknown: true }))
    store.setOutgoing(row.id, resultOf(outcome))
    if (outcome.ok || outcome.unknown) store.setPassed(said, row.to)
    if (outcome.ok && row.intro) store.setIntroduction(to.wake ?? sessionKey(row.to, to.session), row.intro, row.at)
    onChange()
  }
  /** The open session that got a message. A session may have another name by now, so the one that has read it counts first. */
  const sessionOf = (row: OutgoingRow): string | null => {
    const state = states().find((s) => s.personId === row.to)
    const sessions = state?.sessions ?? []
    const reader = store.readerOf(row)
    const name = state?.consoles?.find((c) => c.sessionId === reader)?.name
    const own = sessions.filter((s) => (name !== undefined ? s === name : row.session === undefined || s === row.session))
    return own.length === 1 ? own[0]! : null
  }
  /** Only the session that got the message can ignore it. Nothing for an agent that isn't running. */
  const noteAbout = (row: OutgoingRow, at: string, id: string, text: string): OutgoingRow[] => {
    const state = states().find((s) => s.personId === row.to)
    const sessions = state?.sessions ?? []
    if (sessions.length === 0) return []
    const session = sessionOf(row)
    const note = { id, at, to: row.to, text, urgent: false, answers: null, msgId: null, removes: row.id }
    if (state?.roleProblem) return [{ ...note, state: 'failed', reason: 'The role of this agent isn’t active, so nothing is sent to it.' }]
    return [session !== null
      ? { ...note, session, state: 'sending', reason: null }
      : { ...note, state: 'failed', reason: 'The session that got the message is closed, or can’t be told apart from another one.' }]
  }
  /** What is on its way about a message, by its id. Agents have to get the notes about it and its new version in this order. */
  const onItsWay = new Map<string, Promise<void>>()
  const inTurn = (id: string | undefined, work: () => Promise<void>): Promise<void> => {
    if (id === undefined) return work()
    const turn = (onItsWay.get(id)?.then(work, work) ?? work()).finally(() => { if (onItsWay.get(id) === turn) onItsWay.delete(id) })
    onItsWay.set(id, turn)
    return turn
  }
  const deliverNotes = (notes: OutgoingRow[]): Promise<void> =>
    Promise.all(notes.flatMap((n) => (n.session ? [inTurn(n.removes, () => deliver(n, { session: n.session! }))] : []))).then(() => undefined)
  /** How the message begins that its agent has: when a new version didn't arrive, that is still the one before. */
  const knownText = (row: OutgoingRow): string | undefined => (row.state === 'failed' || row.state === 'waiting' ? row.replaces : row.text)
  const removalNotes = (rows: OutgoingRow[], at: string): OutgoingRow[] => rows.filter((r) => !r.removes).flatMap((r) => {
    const text = knownText(r)
    return text === undefined ? [] : noteAbout(r, at, `removal-${r.id}`, removalText(text))
  })
  const wasTold = (row: OutgoingRow): boolean => {
    const note = store.notesAbout(row.id).find((n) => n.id === holdId(row, row.editingAt!))
    return note !== undefined && note.state !== 'failed'
  }
  /** The message that is being replaced, for a new version of it. */
  const replacedBy = ({ replaces }: NewMessage): OutgoingRow[] => {
    if (replaces === undefined) return []
    const rows = store.outgoingOf(replaces)
    if (rows.length === 0 || rows.some((r) => !r.editingAt)) throw new MessageRefused('The message you were editing no longer exists, or isn’t being edited any more.')
    return rows
  }
  /** Also when another message is bringing it. */
  const isOnItsWay = (r: OutgoingRow): boolean => r.state === 'sending' || (r.state === 'waiting' && r.carrier !== undefined)
  const nameOf = (id: string) => store.people().find((p) => p.id === id)?.name ?? id
  /** Whether a receiver is the session that has the old version. */
  const hasOld = (o: OutgoingRow, r: Receiver): boolean => r.personId === o.to && (r.wake ? [undefined, r.wake].includes(store.readerOf(o)) : r.session === sessionOf(o))
  /** Someone who has the old version and can't be told about the new one would go on with the wrong one. */
  const checkMissing = (old: OutgoingRow[], to: Receiver[]) => {
    const missing = old.find((o) => knownText(o) !== undefined && !to.some((r) => r.personId === o.to) && (states().find((s) => s.personId === o.to)?.sessions ?? []).length === 0)
    if (missing) throw new MessageRefused(`${nameOf(missing.to)} got the old version, but can’t be reached now. Nothing was sent. Start ${nameOf(missing.to)} and send again, or keep the old one.`)
  }
  /** Those who got the old version, but don't get the new one in the same session. */
  const leftOut = (old: OutgoingRow[], to: Receiver[], at: string): OutgoingRow[] => removalNotes(old.filter((o) => !to.some((r) => hasOld(o, r))), at)
  /** Copies for those who get it later. Whoever isn't in the conversation, or gets it now, isn't meant. */
  const waitingRows = ({ id, to, text, urgent, answers, waits = [] }: NewMessage, chat: Conversation | undefined, at: string): OutgoingRow[] => {
    if (!chat || urgent) return []
    const members = store.people().filter((p) => waits.includes(p.id) && chat.members.includes(p.id) && !p.former && !p.candidate && !to.some((r) => r.personId === p.id))
    return members.map((p) => ({ id: `${id}:${p.id}`, at, to: p.id, text, urgent, answers, chat: chat.id, state: 'waiting', reason: null, msgId: null }))
  }
  return {
    /** A message from another agent. */
    async passOn(to: Receiver, { id, text }: { id: string; text: string }): Promise<SendOutcome> {
      checkReceiver(to)
      return alone(to, async () => {
        // It may have waited for another message.
        checkReceiver(to)
        if (store.isMailPaused()) return { ok: false, reason: 'Messages between agents are paused.', unknown: false }
        return passText(to.personId, to.session, { id, text, urgent: false, colleague: true })
      })
    },
    hearsOthers,
    /** For `staysLimited` and the `carry` after it, which belong together. */
    alone,
    /** Whether a session in pi was limited after all of this was written, so that it can't lift the limit. */
    staysLimited({ personId, session }: Receiver, rows: Pick<OutgoingRow, 'at'>[]): boolean {
      const at = store.limitedAt(sessionKey(personId, session))
      return at !== null && rows.every((r) => r.at <= at)
    },
    /** Brings waiting messages to someone who is back. False when nothing was sent, and they wait on. Never twice: when it isn't known whether it arrived, it counts as sent. */
    async carry({ id, to, chat, text, rows, limited = false }: Carried): Promise<boolean> {
      checkReceiver(to)
      const at = new Date().toISOString()
      const intro = introFor(to, false, at)
      const row: OutgoingRow = { id, at, to: to.personId, session: to.session, text, urgent: false, answers: null, chat: chat.id, ...(hasSignal(chat) && { phone: true }), ...(intro && { intro }), state: 'sending', reason: null, msgId: null }
      store.transaction(() => {
        store.addOutgoing(row)
        rows.forEach((r) => store.setCarrier(r.id, id))
      })
      await deliver(row, to, [], limited)
      const sent = store.outgoingOf(id)[0]
      if (!sent || sent.state === 'failed') {
        store.dropCarrier(id)
        return false
      }
      store.transaction(() => rows.forEach((r) => {
        store.setOutgoing(r.id, { state: sent.state, reason: sent.reason, msgId: sent.msgId ?? id })
        store.setOutgoingSession(r.id, to.session)
      }))
      onChange()
      return true
    },
    /** The user begins to write a new version of a message: its agents are asked to wait. Throws at once when that isn't possible. */
    hold(id: string): Promise<void> {
      const rows = store.outgoingOf(id)
      if (rows.length === 0 || rows.some((r) => r.removes)) throw new MessageRefused('This message no longer exists.', 404)
      if (rows.some(isOnItsWay)) throw new MessageRefused('This message is still being sent. Try again in a moment.')
      if (rows.some((r) => store.hasLaterOutgoing(r))) throw new MessageRefused('You have already sent something newer. Write a new message instead.')
      const fresh = rows.filter((r) => !r.editingAt)
      const at = new Date().toISOString()
      const notes = fresh.filter((r) => r.state !== 'failed' && r.state !== 'waiting').flatMap((r) => noteAbout(r, at, holdId(r, at), holdText(r.text)))
      store.transaction(() => {
        fresh.forEach((r) => store.setEditing(r.id, at))
        notes.forEach((n) => store.addOutgoing(n))
      })
      onChange()
      return deliverNotes(notes)
    },
    /** The old version stays. Those who were asked to wait are told. */
    release(id: string): Promise<void> {
      const rows = store.outgoingOf(id).filter((r) => r.editingAt)
      const at = new Date().toISOString()
      const notes = rows.filter(wasTold).flatMap((r) => {
        const id = `resume-${at}-${r.id}`
        const told = noteAbout(r, at, id, resumeText(r.text))
        return told.length > 0 ? told : [{ id, at, to: r.to, text: resumeText(r.text), urgent: false, answers: null, msgId: null, removes: r.id, state: 'failed' as const, reason: 'This agent isn’t running. It was asked to wait, so tell it to go on when it is back.' }]
      })
      store.transaction(() => {
        rows.forEach((r) => store.setEditing(r.id, null))
        notes.forEach((n) => store.addOutgoing(n))
      })
      onChange()
      return deliverNotes(notes)
    },
    /**
     * Takes a message out of the history and tells everyone who got it. Throws at once when that isn't possible.
     * Otherwise ends when everyone has been told.
     */
    withdraw(id: string): Promise<void> {
      const rows = store.outgoingOf(id)
      if (rows.length === 0) throw new MessageRefused('This message no longer exists.', 404)
      if (rows.some(isOnItsWay)) throw new MessageRefused('This message is still being sent. Try again in a moment.')
      const at = new Date().toISOString()
      const notes = removalNotes(rows, at)
      store.transaction(() => {
        rows.forEach((r) => store.removeOutgoing(r.id, at))
        notes.forEach((n) => store.addOutgoing(n))
      })
      onChange()
      return deliverNotes(notes)
    },
    /** Throws at once when a receiver can't be reached; nothing is sent then. Otherwise ends when every result is known. */
    send(message: NewMessage): Promise<void> {
      const { id, text, urgent, answers, audience } = message
      // A page that doesn't know yet may still ask for the session that a copy has replaced.
      const retired = store.retired()
      const to = message.to.map(({ wake: sleeper, ...r }) => (sleeper && !retired.has(sleeper) ? { ...r, wake: sleeper } : r))
      const chat = chatFor(message)
      const isTogether = (id: string) => !audience && chat !== undefined && chat.members.includes(id)
      if ((audience || to.length > 1) && store.people().some((p) => p.candidate && to.some((r) => r.personId === p.id) && !isTogether(p.id))) throw new MessageRefused('A candidate only gets messages in their own conversation.')
      const at = new Date().toISOString()
      const later = waitingRows(message, chat, at)
      const isShared = chat !== undefined && to.length + later.length > 1
      // Asked again after a lost connection, the old version is gone already.
      const old = to.every((r) => store.hasOutgoing(`${id}:${r.personId}`)) ? [] : replacedBy(message)
      checkMissing(old, to)
      const replaces = (r: Receiver) => {
        const before = old.find((o) => hasOld(o, r))
        const known = before && knownText(before)
        return known && startOf(known)
      }
      const planned = to.map((receiver) => ({ receiver, intro: introFor(receiver, urgent, at), due: dueFor(receiver, urgent), said: chat && !urgent ? saidIn(chat.id, receiver.personId, hearsOthers(receiver) !== 'yes') : null, start: replaces(receiver) })).map(({ receiver, intro, due: tasks, said, start }) => ({ receiver, intro, start, said, due: [said && alsoSaid(said.text), tasks].filter(Boolean).join('\n\n') })).map(({ receiver, intro, due, said, start }) => ({
        receiver, said: said?.items, row: { id: `${id}:${receiver.personId}`, at, to: receiver.personId, session: receiver.session, text, urgent, answers, ...(audience && { audience }), ...(chat && { chat: chat.id }), ...(((chat && hasSignal(chat)) || isFromPhone(id)) && { phone: true }), ...(isShared && { also: othersIn([...to, ...later.map((r) => ({ personId: r.to, session: '' }))], receiver.personId) }), ...(start && { replaces: start }), ...(due && { due }), ...(intro && { intro }), state: 'sending', reason: null, msgId: null } satisfies OutgoingRow,
      }))
      const isNew = planned.filter(({ row }) => !store.hasOutgoing(row.id))
      isNew.forEach(({ receiver }) => checkReceiver(receiver))
      const notes = leftOut(old, to, at)
      const saved = store.transaction(() => {
        old.forEach((o) => store.removeOutgoing(o.id, at))
        notes.forEach((n) => store.addOutgoing(n))
        later.forEach((r) => store.addOutgoing(r))
        return isNew.filter(({ row }) => store.addOutgoing(row))
      })
      if (saved.length > 0) onChange()
      return Promise.all([deliverNotes(notes), ...saved.map(({ receiver, row, said }) => inTurn(old.find((o) => o.to === row.to)?.id, () => deliver(row, receiver, said)))]).then(() => undefined)
    },
  }
}
