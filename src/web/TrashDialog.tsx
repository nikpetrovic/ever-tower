import { useEffect, useState } from 'react'
import { daysLeft, TRASH_DAYS } from '../shared/trash.ts'
import type { TrashEntry, TrashKind } from '../shared/trash.ts'
import { loadTrash, send } from './api.ts'
import { Modal } from './Modal.tsx'

const KIND: Record<TrashKind, string> = { task: 'Task', request: 'Request with its tasks', workflow: 'Workflow', role: 'Role', conversation: 'Conversation', group: 'Connected projects' }
const PLACE: Record<TrashKind, string> = { task: 'Tasks', request: 'Tasks', workflow: 'Workflows', role: 'Roles', conversation: 'the menu', group: 'the menu, under Connected projects' }
const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** What the user deleted in the last days, to take back. */
export function TrashDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => Promise<void> }) {
  const [entries, setEntries] = useState<TrashEntry[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [restored, setRestored] = useState<TrashEntry | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { loadTrash().then(setEntries, (e: unknown) => setError(messageOf(e))) }, [])
  const restore = async (entry: TrashEntry) => {
    setBusy(true)
    setError(null)
    setRestored(null)
    try {
      await send('POST', `/api/trash/${encodeURIComponent(entry.id)}/restore`)
      setRestored(entry)
      setEntries(await loadTrash())
      await onSaved()
    } catch (e) {
      setError(messageOf(e))
    } finally {
      setBusy(false)
    }
  }
  const now = Date.now()
  return (
    <Modal label="Trash" className="dialog trash-window" onClose={onClose}>
      <header>
        <h1>Trash</h1>
        <button type="button" className="button" onClick={onClose}>Done</button>
      </header>
      <p className="role">What you delete stays here for {TRASH_DAYS} days. Tasks that were in the queue come back as drafts.</p>
      {error && <p className="error" role="alert">{error}</p>}
      {restored && <p className="restored" role="status">“{restored.name}” is back. You find it in {PLACE[restored.kind]}.</p>}
      {entries?.length === 0 && <p className="hint">The trash is empty.</p>}
      {entries && entries.length > 0 && <ul className="trash-list">
        {entries.map((e) => {
          const left = daysLeft(e, now)
          return (
            <li key={e.id}>
              <div><b>{e.name}</b><small>{KIND[e.kind]}{e.project && ` in ${e.project}`}</small><small>Deleted {day.format(new Date(e.at))}, {left} {left === 1 ? 'day' : 'days'} left</small></div>
              <button type="button" className="button" aria-label={`Restore ${e.name}`} disabled={busy} onClick={() => void restore(e)}>Restore</button>
            </li>
          )
        })}
      </ul>}
    </Modal>
  )
}
