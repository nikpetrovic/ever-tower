import { useContext, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { findSecrets } from '../shared/mask.ts'
import { send } from './api.ts'
import { EMPTY_DRAFT, withText } from './draft.ts'
import type { Draft } from './draft.ts'
import { DirectoryContext } from './people.tsx'
import { SIGNAL_TEXT, Undelivered } from './signal.tsx'

/** Writes to the user's own phone. */
export function PhoneComposer({ chat, draft, onDraft }: { chat: string; draft: Draft; onDraft: (draft: Draft) => void }) {
  const { signal } = useContext(DirectoryContext)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const isReady = draft.text.trim() !== '' && !busy
  const submit = async () => {
    if (!isReady) return
    // The same text keeps its id, so trying again after a lost connection can't send it twice.
    const lastTry = draft.lastTry?.content === draft.text ? draft.lastTry : { content: draft.text, id: crypto.randomUUID() }
    onDraft({ ...draft, lastTry })
    setBusy(true)
    setError(null)
    try {
      await send('POST', '/api/signal/messages', { id: lastTry.id, chat, text: draft.text })
      onDraft(EMPTY_DRAFT)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
      box.current?.focus()
    }
  }
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || e.keyCode === 229) return
    e.preventDefault()
    if (!e.repeat) void submit()
  }
  return (
    <form className="composer" aria-label="Write to your phone" onSubmit={(e) => e.preventDefault()}>
      {signal && signal.status !== 'on' && <p className="error" role="status">Signal: {SIGNAL_TEXT[signal.status].toLowerCase()}.</p>}
      <Undelivered />
      <textarea ref={box} aria-label="Message" rows={4} maxLength={10_000} value={draft.text} placeholder="Write to your phone. Shift+Enter starts a new line." onChange={(e) => onDraft(withText(draft, e.target.value))} onKeyDown={onKeyDown} />
      {findSecrets(draft.text).length > 0 && <p className="error" role="status">This looks like it contains a password or key. That part won’t be sent.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        {draft.text !== '' && !busy && <button type="button" onClick={() => { onDraft(EMPTY_DRAFT); box.current?.focus() }}>Cancel</button>}
        <button type="button" className="primary" disabled={!isReady} onClick={() => void submit()}>{busy ? 'Sending…' : 'Send'}</button>
      </div>
    </form>
  )
}
