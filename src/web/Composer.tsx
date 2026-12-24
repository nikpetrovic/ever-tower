import { useContext, useLayoutEffect, useRef, useState } from 'react'
import { findSecrets } from '../shared/mask.ts'
import { sendMessage } from './api.ts'
import type { OutgoingMessage } from './api.ts'
import { EMPTY_DRAFT, hasContent, receiversOf, withoutAnswer } from './draft.ts'
import type { Draft, DraftReceiver } from './draft.ts'
import { DirectoryContext } from './people.tsx'
import { TagBox } from './TagBox.tsx'

interface Props { draft: Draft; onDraft: (draft: Draft) => void }

function Receiver({ receiver, draft, onDraft }: Props & { receiver: DraftReceiver }) {
  const { person, sessions, session } = receiver
  const isAnswered = draft.answers?.personId === person.id
  return (
    <li>
      <span>{person.name}</span>
      {isAnswered && <button type="button" aria-label={`Don’t answer ${person.name}`} onClick={() => onDraft(withoutAnswer(draft))}>×</button>}
      {sessions.length > 1 && (
        <select aria-label={`Session of ${person.name}`} value={session ?? ''} onChange={(e) => onDraft({ ...draft, sessions: { ...draft.sessions, [person.id]: e.target.value } })}>
          <option value="" disabled>Choose a session</option>
          {sessions.map((s) => <option key={s}>{s}</option>)}
        </select>
      )}
      {sessions.length === 0 && <p className="error">{person.name} is not running.</p>}
    </li>
  )
}

/** Where the user writes to the agents. Nothing is sent without a click. */
export function Composer({ draft, onDraft }: Props) {
  const { people, states } = useContext(DirectoryContext)
  const box = useRef<HTMLTextAreaElement>(null)
  const lastTry = useRef<{ content: string; id: string } | null>(null)
  const answered = useRef(draft.answers)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [warnsOfSecret, setWarnsOfSecret] = useState(false)

  useLayoutEffect(() => {
    if (draft.answers && draft.answers !== answered.current) {
      box.current?.focus()
      box.current?.setSelectionRange(draft.text.length, draft.text.length)
    }
    answered.current = draft.answers
  }, [draft.answers])

  const receivers = receiversOf(draft, people, states)
  const isReady = hasContent(draft) && receivers.length > 0 && receivers.every((r) => r.session !== null) && !busy
  const change = (next: Draft) => {
    setWarnsOfSecret(false)
    onDraft(next)
  }
  const send = async () => {
    const message: Omit<OutgoingMessage, 'id'> = {
      to: receivers.map((r) => ({ personId: r.person.id, session: r.session! })), text: draft.text, urgent: draft.urgent, answers: draft.answers?.itemId ?? null,
    }
    // The same message keeps its id, so trying again after a lost connection can't send it twice.
    const content = JSON.stringify(message)
    if (lastTry.current?.content !== content) lastTry.current = { content, id: crypto.randomUUID() }
    setBusy(true)
    setError(null)
    try {
      await sendMessage({ id: lastTry.current.id, ...message })
      lastTry.current = null
      setWarnsOfSecret(false)
      onDraft(EMPTY_DRAFT)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const askOrSend = () => {
    if (findSecrets(draft.text).length > 0 && !warnsOfSecret) setWarnsOfSecret(true)
    else void send()
  }
  return (
    <form className="composer" aria-label="Write to the agents" onSubmit={(e) => e.preventDefault()}>
      {receivers.length > 0 && <ul className="receivers" aria-label="Receivers">{receivers.map((r) => <Receiver key={r.person.id} receiver={r} draft={draft} onDraft={change} />)}</ul>}
      <TagBox box={box} text={draft.text} people={people} onChange={(text) => change({ ...draft, text })} />
      {warnsOfSecret && <p className="error">This looks like it contains a password or key. The agent will see it.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button type="button" className="primary" disabled={!isReady} onClick={askOrSend}>{busy ? 'Sending…' : warnsOfSecret ? 'Send anyway' : 'Send'}</button>
      </div>
    </form>
  )
}
