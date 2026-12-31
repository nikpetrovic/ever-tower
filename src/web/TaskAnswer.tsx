import { useContext, useState } from 'react'
import type { Item, Person } from '../shared/types.ts'
import { EMPTY_DRAFT, receiverFor } from './draft.ts'
import type { Draft } from './draft.ts'
import { DirectoryContext } from './people.tsx'
import { useSend } from './useSend.ts'

/** Answers the worker of a task that waits for the user. */
export function TaskAnswer({ worker, items, question }: { worker: Person; items: Item[]; /** Without one, the last thing they asked. */ question?: Item }) {
  const { states, people } = useContext(DirectoryContext)
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT)
  const [sent, setSent] = useState(false)
  const asked = question ?? items.findLast((i) => i.kind === 'closing' && i.forYou === 'open' && i.from.type === 'person' && i.from.personId === worker.id)
  const session = states.find((s) => s.personId === worker.id)?.consoles?.find((c) => c.sessionId === asked?.sessionId)?.name
  const full: Draft = { ...draft, answers: asked ? { itemId: asked.id, personId: worker.id, quote: '' } : null, sessions: session ? { [worker.id]: session } : {} }
  const { busy, error, send } = useSend(full, people, setDraft, { isChat: true, ...(asked?.chat && { chat: asked.chat }) })
  const receiver = receiverFor(worker, full, states)
  const why = receiver.blocked ?? (receiver.session !== null ? null : receiver.sessions.length > 1 ? `${worker.name} has several sessions open. Answer in your conversation, where you can choose one.` : `${worker.name} isn’t running.`)
  if (sent) return <p className="role" role="status">Sent. {worker.name} goes on as soon as the answer is read.</p>
  if (why) return <p className="hint">{why}</p>
  return (
    <div className="decision">
      <label htmlFor={`answer-${question?.id ?? worker.id}`}>Your answer to {worker.name}</label>
      <textarea id={`answer-${question?.id ?? worker.id}`} rows={3} value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} />
      <button type="button" className="primary" disabled={busy || !draft.text.trim()} onClick={() => void send([receiver]).then((ok) => { if (ok) setSent(true) })}>{busy ? 'Sending…' : 'Send'}</button>
      <small>If {worker.name} asks for an approval in the console, you have to give it there.</small>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  )
}
