import { useEffect, useRef, useState } from 'react'
import { daysLeft, TRASH_DAYS } from '../shared/trash.ts'
import type { TrashEntry, TrashKind } from '../shared/trash.ts'
import { loadTrash, send } from './api.ts'

interface Section { title: string; kinds: TrashKind[]; /** Where something is after it was restored. */ place: string }
/** In the order of the page. A new kind of thing only needs its place here. */
const SECTIONS: Section[] = [
  { title: 'Tasks', kinds: ['task', 'request'], place: 'Tasks' },
  { title: 'Conversations', kinds: ['conversation'], place: 'the menu' },
  { title: 'Workflows', kinds: ['workflow'], place: 'Workflows' },
  { title: 'Roles', kinds: ['role'], place: 'Roles' },
  { title: 'Connected projects', kinds: ['group'], place: 'the menu, under Connected projects' },
]
/** What the title of the section doesn't say. */
const NOTE: Partial<Record<TrashKind, string>> = { request: 'Request with its tasks' }
const ALL = 'all'
const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** What the user deleted in the last days, to take back or to delete forever. */
export function TrashPage({ onSaved }: { onSaved: () => Promise<void> }) {
  const [entries, setEntries] = useState<TrashEntry[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  /** What the user is asked about: the id of an entry, or everything. */
  const [asked, setAsked] = useState<string | null>(null)
  const page = useRef<HTMLDivElement>(null)
  // On a narrow screen, the menu is above it.
  useEffect(() => { page.current?.scrollIntoView?.({ block: 'start' }) }, [])
  useEffect(() => { loadTrash().then(setEntries, (e: unknown) => setError(messageOf(e))) }, [])
  const act = async (work: () => Promise<void>, message: string) => {
    setBusy(true)
    setError(null)
    setDone(null)
    try {
      await work()
      setDone(message)
      setEntries(await loadTrash())
      await onSaved()
    } catch (e) {
      setError(messageOf(e))
    } finally {
      setBusy(false)
      setAsked(null)
    }
  }
  const url = (e: TrashEntry) => `/api/trash/${encodeURIComponent(e.id)}`
  const ask = (id: string) => { setError(null); setDone(null); setAsked(id) }
  const question = (yes: string, label: string, onYes: () => void) => (
    <>
      <button type="button" className="button" autoFocus disabled={busy} onClick={() => setAsked(null)}>Cancel</button>
      <button type="button" className="button forever" aria-label={label} disabled={busy} onClick={onYes}>{yes}</button>
    </>
  )
  const row = (e: TrashEntry, place: string) => {
    const left = daysLeft(e, Date.now())
    return (
      <li key={e.id}>
        <div><b>{e.name}</b><small>{[NOTE[e.kind], e.project, `deleted ${day.format(new Date(e.at))}`, `${left} ${left === 1 ? 'day' : 'days'} left`].filter(Boolean).join(', ')}</small></div>
        <div className="trash-buttons">
          {asked === e.id ? question('Yes, delete forever', `Yes, delete ${e.name} forever`, () => void act(() => send('DELETE', url(e)), `“${e.name}” is deleted forever.`)) : <>
            <button type="button" className="button" aria-label={`Restore ${e.name}`} disabled={busy} onClick={() => void act(() => send('POST', `${url(e)}/restore`), `“${e.name}” is back. You find it in ${place}.`)}>Restore</button>
            <button type="button" className="button delete" aria-label={`Delete ${e.name} forever`} disabled={busy} onClick={() => ask(e.id)}>Delete forever</button>
          </>}
        </div>
      </li>
    )
  }
  return (
    <div className="settings-page trash-page" ref={page}>
      <header>
        <h1>Trash</h1>
        {entries && entries.length > 0 && <div className="trash-buttons">
          {asked === ALL
            ? question(`Yes, delete all ${entries.length} forever`, `Yes, delete all ${entries.length} forever`, () => void act(() => send('POST', '/api/trash/empty', { ids: entries.map((e) => e.id) }), 'Everything is deleted forever.'))
            : <button type="button" className="button delete" disabled={busy} onClick={() => ask(ALL)}>Empty trash</button>}
        </div>}
      </header>
      <p className="hint">What you delete stays here for {TRASH_DAYS} days. Tasks that were in the queue come back as drafts.</p>
      {error && <p className="error" role="alert">{error}</p>}
      {done && <p className="done" role="status">{done}</p>}
      {entries?.length === 0 && <p className="nothing">The trash is empty.</p>}
      {SECTIONS.map(({ title, kinds, place }) => {
        const here = (entries ?? []).filter((e) => kinds.includes(e.kind))
        return here.length > 0 && (
          <section key={title} aria-label={`${title} (${here.length})`}>
            <h2>{title} <small>{here.length}</small></h2>
            <ul className="trash-list">{here.map((e) => row(e, place))}</ul>
          </section>
        )
      })}
    </div>
  )
}
