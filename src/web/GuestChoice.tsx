import { useContext, useState } from 'react'
import type { FormEvent } from 'react'
import type { Person } from '../shared/types.ts'
import { send } from './api.ts'
import { Modal } from './Modal.tsx'
import { DirectoryContext, Face } from './people.tsx'

const isColleague = (p: Person) => !p.former && !p.candidate

/** Who introduces the work to a candidate. */
export function GuestChoice({ chosen, onChange }: { chosen: string[]; onChange: (chosen: string[]) => void }) {
  const { everyone, states } = useContext(DirectoryContext)
  const isThere = (id: string) => (states.find((s) => s.personId === id)?.sessions ?? []).length > 0
  const colleagues = everyone.filter(isColleague)
  if (colleagues.length === 0) return null
  return (
    <fieldset className="guests">
      <legend>Who introduces the work?</legend>
      {colleagues.map((p) => (
        <label key={p.id}>
          <input type="checkbox" checked={chosen.includes(p.id)} onChange={() => onChange(chosen.includes(p.id) ? chosen.filter((c) => c !== p.id) : [...chosen, p.id])} />
          <Face person={p} size={28} /> <span>{p.name}{!isThere(p.id) && <small>Offline: comes later</small>}</span>
        </label>
      ))}
      <p className="hint">They join the conversation and tell the candidate what you have discussed with them. It costs one answer of each, and one for each question later.</p>
    </fieldset>
  )
}

/** Changes who is in the conversation with a candidate. */
export function GuestDialog({ candidate, guests, onClose, onDone }: { candidate: Person; guests: string[]; onClose: () => void; onDone: () => Promise<void> }) {
  const [chosen, setChosen] = useState(guests)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const save = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await send('PUT', `/api/candidates/${encodeURIComponent(candidate.id)}/guests`, { people: chosen })
      onClose()
      await onDone()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setBusy(false)
    }
  }
  return (
    <Modal label="Colleagues in this conversation" className="dialog" onClose={onClose}>
      <form onSubmit={(e) => void save(e)}>
        <h1>Colleagues in this conversation</h1>
        <GuestChoice chosen={chosen} onChange={setChosen} />
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions">
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="submit" className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Modal>
  )
}
