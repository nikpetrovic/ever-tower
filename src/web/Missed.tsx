import { useContext, useState } from 'react'
import type { Item } from '../shared/types.ts'
import { send } from './api.ts'
import { DirectoryContext } from './people.tsx'

/** Colleagues whom a reply addresses, but who got nothing because someone's role allows no messages. One click passes it on. */
export function Missed({ item }: { item: Item }) {
  const { people, states } = useContext(DirectoryContext)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { from, missed = [], passed = [] } = item
  const author = from.type === 'person' ? people.find((p) => p.id === from.personId) : undefined
  if (!author || (missed.length === 0 && passed.length === 0)) return null
  const isMute = (id: string) => states.find((s) => s.personId === id)?.mail === 'none'
  const open = people.filter((p) => missed.includes(p.id) && (isMute(author.id) || isMute(p.id)))
  const pass = async (to: string) => {
    setBusy(true)
    setError(null)
    try {
      await send('POST', `/api/items/${encodeURIComponent(item.id)}/pass`, { to })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      {open.map((p) => (
        <div key={p.id} className="missed">
          <p><b>{p.name} didn’t get this</b>, because the role of {isMute(author.id) ? author.name : p.name} allows no messages.</p>
          <button type="button" className="button" disabled={busy} onClick={() => void pass(p.id)}>Pass on to {p.name}</button>
        </div>
      ))}
      {passed.map(({ personId, isRead }) => {
        const name = people.find((p) => p.id === personId)?.name
        return name && <p key={personId} className="passed" role="status">{isRead ? `Passed on to ${name}.` : `On its way to ${name}.`}</p>
      })}
      {error && <p className="error" role="alert">{error}</p>}
    </>
  )
}
