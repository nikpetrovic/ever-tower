import type { PersonState } from '../shared/types.ts'
import type { Courier, SendOutcome } from './courier.ts'
import { introductionFor } from './introduction.ts'
import { removalText, sentText } from '../shared/broadcast.ts'
import type { Outgoing } from '../shared/types.ts'
import { TOOL_NAMES } from '../shared/tools.ts'
import type { PiLink } from './piLink.ts'
import type { OutgoingRow, Store } from './store.ts'
import type { Woken } from './wake.ts'

export interface Receiver { personId: string; /** Name of the session that gets the message. */ session: string; /** ID of the closed session to wake for it. */ wake?: string }
/** `id` is made by the page, so that a repeated request can't send the message again. */
export interface NewMessage { id: string; to: Receiver[]; text: string; urgent: boolean; answers: string | null; audience?: Outgoing['audience'] | null; /** The conversation it is written in. */ chat?: string }

interface Deps { store: Store; courier: Courier; /** For people who work in pi. */ pi?: Pick<PiLink, 'send'>; copilot?: Pick<PiLink, 'send'>; states: () => PersonState[]; /** Opens a closed session again. */ wake?: (sessionId: string) => Promise<Woken>; /** Someone's session is just being replaced. */ isBusy?: (personId: string) => boolean; onChange: () => void }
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
export function createOutbox({ store, courier, pi, copilot, states, wake, isBusy = () => false, onChange }: Deps) {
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
    const text = introductionFor(person, people, folderOutside(person.id))
    const known = store.introduction(sleeper ?? sessionKey(personId, session))
    return known?.text === text && Date.parse(at) - Date.parse(known.at) < REPEAT_AFTER_MS ? undefined : text
  }
  /** Only when the conversation still exists and nobody else gets the message. */
  const chatFor = ({ chat, to, audience }: NewMessage): string | undefined => {
    const members = store.conversations().find((c) => c.id === chat)?.members
    return !audience && Array.isArray(members) && to.every((r) => members.includes(r.personId)) ? chat : undefined
  }
  const othersIn = (to: Receiver[], personId: string): string =>
    list.format(to.filter((r) => r.personId !== personId).map((r) => store.people().find((p) => p.id === r.personId)?.name ?? r.personId))
  const pass = async (row: OutgoingRow, session: string): Promise<SendOutcome> => {
    const text = sentText(row)
    // The session decides, not the person: an older one may be in another tool.
    const console = states().find((s) => s.personId === row.to)?.consoles?.find((c) => c.name === session)
    const { tool } = console ?? store.people().find((p) => p.id === row.to) ?? {}
    if (!tool) return courier(session, text)
    const link = { pi, copilot }[tool]
    const sessionId = console?.sessionId
    if (!link || !sessionId) return { ok: false, reason: `This ${TOOL_NAMES[tool]} session is no longer open.`, unknown: false }
    return link.send(sessionId, { id: row.id, text, urgent: row.urgent })
  }
  const open = async (row: OutgoingRow, sleeper: string): Promise<Woken> => {
    const woken = await wake!(sleeper)
    if (woken.ok && woken.name !== row.session) store.setOutgoingSession(row.id, woken.name)
    return woken
  }
  const deliver = async (row: OutgoingRow, to: Omit<Receiver, 'personId'>) => {
    const woken: Woken = to.wake ? await open(row, to.wake) : { ok: true, name: to.session }
    const outcome = !woken.ok ? { ...woken, unknown: false } : await pass(row, woken.name).catch((error: Error): SendOutcome => ({ ok: false, reason: error.message, unknown: true }))
    store.setOutgoing(row.id, resultOf(outcome))
    if (outcome.ok && row.intro) store.setIntroduction(to.wake ?? sessionKey(row.to, to.session), row.intro, row.at)
    onChange()
  }
  /** Only the session that got the message can ignore it. Nothing for an agent that isn't running. */
  const noteAbout = (row: OutgoingRow, at: string): OutgoingRow[] => {
    const state = states().find((s) => s.personId === row.to)
    const sessions = state?.sessions ?? []
    if (sessions.length === 0) return []
    const own = sessions.filter((s) => row.session === undefined || s === row.session)
    const note = { id: `removal-${row.id}`, at, to: row.to, text: removalText(row.text), urgent: false, answers: null, msgId: null, removes: row.id }
    if (state?.roleProblem) return [{ ...note, state: 'failed', reason: 'The role of this agent isn’t active, so nothing is sent to it.' }]
    return [own.length === 1
      ? { ...note, session: own[0]!, state: 'sending', reason: null }
      : { ...note, state: 'failed', reason: 'The session that got the message is closed, or can’t be told apart from another one.' }]
  }
  return {
    /**
     * Takes a message out of the history and tells everyone who got it. Throws at once when that isn't possible.
     * Otherwise ends when everyone has been told.
     */
    withdraw(id: string): Promise<void> {
      const rows = store.outgoingOf(id)
      if (rows.length === 0) throw new MessageRefused('This message no longer exists.', 404)
      if (rows.some((r) => r.state === 'sending')) throw new MessageRefused('This message is still being sent. Try again in a moment.')
      const at = new Date().toISOString()
      const notes = rows.filter((r) => r.state !== 'failed' && !r.removes).flatMap((r) => noteAbout(r, at))
      store.transaction(() => {
        rows.forEach((r) => store.removeOutgoing(r.id, at))
        notes.forEach((n) => store.addOutgoing(n))
      })
      onChange()
      return Promise.all(notes.flatMap((n) => (n.session ? [deliver(n, { session: n.session })] : []))).then(() => undefined)
    },
    /** Throws at once when a receiver can't be reached; nothing is sent then. Otherwise ends when every result is known. */
    send(message: NewMessage): Promise<void> {
      const { id, text, urgent, answers, audience } = message
      // A page that doesn't know yet may still ask for the session that a copy has replaced.
      const retired = store.retired()
      const to = message.to.map(({ wake: sleeper, ...r }) => (sleeper && !retired.has(sleeper) ? { ...r, wake: sleeper } : r))
      if ((audience || to.length > 1) && store.people().some((p) => p.candidate && to.some((r) => r.personId === p.id))) throw new MessageRefused('A candidate only gets messages in their own conversation.')
      const chat = chatFor(message)
      const isShared = chat !== undefined && to.length > 1
      const at = new Date().toISOString()
      const planned = to.map((receiver) => ({ receiver, intro: introFor(receiver, urgent, at) })).map(({ receiver, intro }) => ({
        receiver, row: { id: `${id}:${receiver.personId}`, at, to: receiver.personId, session: receiver.session, text, urgent, answers, ...(audience && { audience }), ...(chat && { chat }), ...(isShared && { also: othersIn(to, receiver.personId) }), ...(intro && { intro }), state: 'sending', reason: null, msgId: null } satisfies OutgoingRow,
      }))
      const isNew = planned.filter(({ row }) => !store.hasOutgoing(row.id))
      isNew.forEach(({ receiver }) => checkReceiver(receiver))
      const saved = store.transaction(() => isNew.filter(({ row }) => store.addOutgoing(row)))
      if (saved.length > 0) onChange()
      return Promise.all(saved.map(({ receiver, row }) => deliver(row, receiver))).then(() => undefined)
    },
  }
}
