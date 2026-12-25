import { useContext, useLayoutEffect, useRef, useState } from 'react'
import type { MouseEvent } from 'react'
import { findSecrets } from '../shared/mask.ts'
import type { Item } from '../shared/types.ts'
import { EMPTY_DRAFT, hasContent, receiversOf, withoutAnswer } from './draft.ts'
import type { Draft, DraftReceiver } from './draft.ts'
import { AnswerPlaceHint } from './AnswerPlace.tsx'
import { DirectoryContext } from './people.tsx'
import { SessionChoice } from './SessionChoice.tsx'
import { TagBox } from './TagBox.tsx'
import { UrgentDialog } from './UrgentDialog.tsx'
import { useSend } from './useSend.ts'

interface Props { draft: Draft; onDraft: (draft: Draft) => void }

function Receiver({ receiver, draft, onDraft }: Props & { receiver: DraftReceiver }) {
  const { person, sessions } = receiver
  return (
    <li>
      <span>{person.name}</span>
      {draft.answers?.personId === person.id && <button type="button" aria-label={`Don’t answer ${person.name}`} onClick={() => onDraft(withoutAnswer(draft))}>×</button>}
      <SessionChoice receiver={receiver} draft={draft} onDraft={onDraft} />
      {sessions.length === 0 && <p className="error">{person.name} is not running.</p>}
    </li>
  )
}

/** Where the user writes to the agents. Nothing is sent before Enter or the button is pressed. */
export function Composer({ draft, onDraft, feed }: Props & { feed: Item[] }) {
  const { people, states } = useContext(DirectoryContext)
  const box = useRef<HTMLTextAreaElement>(null)
  const answered = useRef(draft.answers)
  const { busy, error, send, clearError } = useSend(draft, onDraft)
  const latest = useRef(draft)
  latest.current = draft
  const [warnsOfSecret, setWarnsOfSecret] = useState(false)
  const [needsReceiver, setNeedsReceiver] = useState(false)
  const [confirming, setConfirming] = useState(false)

  useLayoutEffect(() => {
    if (draft.answers && draft.answers !== answered.current) {
      box.current?.focus()
      box.current?.setSelectionRange(draft.text.length, draft.text.length)
    }
    answered.current = draft.answers
  }, [draft.answers])

  const question = draft.answers && feed.find((i) => i.id === draft.answers?.itemId)
  const receivers = receiversOf(draft, people, states)
  // Who gets an urgent message is decided in its own dialog.
  const isReady = hasContent(draft) && !busy && (draft.urgent || (receivers.length > 0 && receivers.every((r) => r.session !== null)))
  const change = (next: Draft) => {
    setWarnsOfSecret(false)
    setNeedsReceiver(false)
    onDraft(next)
  }
  const sendTo = async (chosen: DraftReceiver[]) => {
    if (!await send(chosen)) return
    setConfirming(false)
    // What was typed in the meantime is kept.
    if (latest.current.text === draft.text) change(EMPTY_DRAFT)
  }
  const submit = () => {
    if (draft.urgent) {
      clearError()
      setConfirming(true)
    } else if (findSecrets(draft.text).length > 0 && !warnsOfSecret) setWarnsOfSecret(true)
    else void sendTo(receivers)
  }
  const onClick = (e: MouseEvent) => {
    // The second click of a double click must not answer a question that has only just appeared.
    if (e.detail <= 1) submit()
  }
  const onEnter = () => {
    if (hasContent(draft) && !draft.urgent && receivers.length === 0) setNeedsReceiver(true)
    // Only the button answers the question about a password, so that pressing Enter twice doesn't.
    else if (isReady && !warnsOfSecret) submit()
  }
  const label = draft.urgent ? 'Send…' : busy ? 'Sending…' : warnsOfSecret ? 'Send anyway' : 'Send'
  return (
    <form className="composer" aria-label="Write to the agents" onSubmit={(e) => e.preventDefault()}>
      {receivers.length > 0 && <ul className="receivers" aria-label="Receivers">{receivers.map((r) => <Receiver key={r.person.id} receiver={r} draft={draft} onDraft={change} />)}</ul>}
      {question && <AnswerPlaceHint item={question} />}
      <TagBox box={box} text={draft.text} people={people} onChange={(text) => change({ ...draft, text })} onEnter={onEnter} />
      {needsReceiver && <p className="error" role="status">Type @ to choose who gets it.</p>}
      {warnsOfSecret && <p className="error">This looks like it contains a password or key. The agent will see it.</p>}
      {error && !confirming && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <label><input type="checkbox" checked={draft.urgent} onChange={(e) => change({ ...draft, urgent: e.target.checked })} /> Urgent</label>
        <button type="button" className="primary" disabled={!isReady} onClick={onClick}>{label}</button>
      </div>
      {confirming && <UrgentDialog draft={draft} feed={feed} busy={busy} error={error} onDraft={change} onClose={() => setConfirming(false)} onSend={(chosen) => void sendTo(chosen)} />}
    </form>
  )
}
