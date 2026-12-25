import type { PersonState } from '../shared/types.ts'
import type { Courier, SendOutcome } from './courier.ts'
import { sentText } from '../shared/broadcast.ts'
import type { Outgoing } from '../shared/types.ts'
import type { PiLink } from './piLink.ts'
import type { OutgoingRow, Store } from './store.ts'

export interface Receiver { personId: string; /** Name of the session that gets the message. */ session: string }
/** `id` is made by the page, so that a repeated request can't send the message again. */
export interface NewMessage { id: string; to: Receiver[]; text: string; urgent: boolean; answers: string | null; audience?: Outgoing['audience'] | null }

interface Deps { store: Store; courier: Courier; /** For people who work in pi. */ pi?: Pick<PiLink, 'send'>; states: () => PersonState[]; onChange: () => void }
export type Outbox = ReturnType<typeof createOutbox>

const CHANGED = 'The helper changed something while sending. Check in the agent’s terminal what arrived.'

/** The user has to change something before the message can be sent. The server answers with this status. */
class MessageRefused extends Error {
  readonly statusCode = 409
}

function resultOf(outcome: SendOutcome): Pick<OutgoingRow, 'state' | 'reason' | 'msgId'> {
  if (outcome.ok) return { state: 'sent', reason: outcome.exact ? null : CHANGED, msgId: outcome.msgId }
  return { state: outcome.unknown ? 'unknown' : 'failed', reason: outcome.reason, msgId: null }
}

/** Sends the user's messages, one helper per receiver. */
export function createOutbox({ store, courier, pi, states, onChange }: Deps) {
  store.forgetSending()

  const checkReceiver = ({ personId, session }: Receiver) => {
    const sessions = states().find((s) => s.personId === personId)?.sessions ?? []
    const count = sessions.filter((s) => s === session).length
    const name = store.people().find((p) => p.id === personId)?.name ?? personId
    if (count === 0) throw new MessageRefused(`${name} is not running.`)
    if (count > 1) throw new MessageRefused(`Two sessions of ${name} share the name “${session}”. Rename one with /rename and send again.`)
  }
  const pass = async (row: OutgoingRow, session: string): Promise<SendOutcome> => {
    const text = sentText(row)
    if (store.people().find((p) => p.id === row.to)?.tool !== 'pi') return courier(session, text)
    const sessionId = states().find((s) => s.personId === row.to)?.consoles?.find((c) => c.name === session)?.sessionId
    if (!pi || !sessionId) return { ok: false, reason: 'This pi session is no longer open.', unknown: false }
    return pi.send(sessionId, { id: row.id, text, urgent: row.urgent })
  }
  const deliver = async (row: OutgoingRow, session: string) => {
    const outcome = await pass(row, session).catch((error: Error): SendOutcome => ({ ok: false, reason: error.message, unknown: true }))
    store.setOutgoing(row.id, resultOf(outcome))
    onChange()
  }
  return {
    /** Throws at once when a receiver can't be reached; nothing is sent then. Otherwise ends when every result is known. */
    send({ id, to, text, urgent, answers, audience }: NewMessage): Promise<void> {
      const at = new Date().toISOString()
      const planned = to.map((receiver) => ({
        receiver, row: { id: `${id}:${receiver.personId}`, at, to: receiver.personId, text, urgent, answers, ...(audience && { audience }), state: 'sending', reason: null, msgId: null } satisfies OutgoingRow,
      }))
      const isNew = planned.filter(({ row }) => !store.hasOutgoing(row.id))
      isNew.forEach(({ receiver }) => checkReceiver(receiver))
      const saved = store.transaction(() => isNew.filter(({ row }) => store.addOutgoing(row)))
      if (saved.length > 0) onChange()
      return Promise.all(saved.map(({ receiver, row }) => deliver(row, receiver.session))).then(() => undefined)
    },
  }
}
