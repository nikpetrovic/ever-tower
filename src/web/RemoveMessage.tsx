import { useContext, useState } from 'react'
import { isSignalItem } from '../shared/signal.ts'
import type { Item } from '../shared/types.ts'
import { send } from './api.ts'
import { DirectoryContext, useParty } from './people.tsx'

const namesOf = (names: string[]) => (names.length > 2 ? `${names.length} agents` : names.join(' and '))

/** What happens when the message is removed. */
function useConsequence(item: Item): string {
  const { everyone, states } = useContext(DirectoryContext)
  const author = useParty(item.from).name
  if (!item.outgoing) return `It disappears only here. ${author} isn’t told.`
  const sent = (item.copies ?? [item]).filter((c) => !['failed', 'waiting'].includes(c.outgoing!.state) || c.outgoing!.edited)
  if (sent.length === 0) return 'It was not sent, so nobody has to be told.'
  const receivers = everyone.filter((p) => sent.some((c) => c.to?.type === 'person' && c.to.personId === p.id))
  const isRunning = (id: string) => (states.find((s) => s.personId === id)?.sessions.length ?? 0) > 0
  const told = receivers.filter((p) => isRunning(p.id)).map((p) => p.name)
  const absent = receivers.filter((p) => !isRunning(p.id)).map((p) => p.name)
  return [
    told.length > 0 && `${namesOf(told)} will be told to ignore it, or to finish it if already started.`,
    absent.length > 0 && `${namesOf(absent)} ${absent.length > 1 ? 'aren’t' : 'isn’t'} running and won’t be told.`,
  ].filter(Boolean).join(' ')
}

/** Takes a message out of the history. Asks first, because it can't be undone. */
export function RemoveMessage({ item, label = 'Remove' }: { item: Item; label?: string }) {
  const [asks, setAsks] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const consequence = useConsequence(item)
  if (isSignalItem(item)) return null
  if ((item.copies ?? [item]).some((c) => c.outgoing?.state === 'sending' || c.outgoing?.editing)) return null
  if (!asks) return <button type="button" onClick={() => setAsks(true)}>{label}</button>

  const remove = async () => {
    setBusy(true)
    setError(null)
    try {
      await send('DELETE', `/api/${item.outgoing ? 'messages' : 'items'}/${encodeURIComponent(item.id)}`)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="remove" role="group" aria-label="Remove this message?">
      <p>{consequence}</p>
      <button type="button" className="danger" disabled={busy} onClick={() => void remove()}>Remove it</button>
      <button type="button" onClick={() => setAsks(false)}>Keep it</button>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  )
}
