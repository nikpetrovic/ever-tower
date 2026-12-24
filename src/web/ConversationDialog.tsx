import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import type { Conversation, Person } from '../shared/types.ts'
import { send } from './api.ts'
import { Face } from './people.tsx'

interface Props { people: Person[]; editing: Conversation | null; onClose: () => void; onSaved: () => Promise<void> }

const MIN_PEOPLE = 2

export function ConversationDialog({ people, editing, onClose, onSaved }: Props) {
  const [members, setMembers] = useState<string[]>([])
  const [typedName, setTypedName] = useState<string | null>(editing?.name ?? null)
  const [withUpdates, setWithUpdates] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const chosen = people.filter((p) => members.includes(p.id))
  const name = typedName ?? chosen.map((p) => p.name).join(' and ')
  const toggle = (id: string) => setMembers(members.includes(id) ? members.filter((m) => m !== id) : [...members, id])
  const run = async (work: () => Promise<void>) => {
    try {
      await work()
      onClose()
      await onSaved()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  const save = (e: FormEvent) => {
    e.preventDefault()
    void run(() => (editing
      ? send('PATCH', `/api/conversations/${editing.id}`, { name })
      : send('POST', '/api/conversations', { name, members: chosen.map((p) => p.id), updates: withUpdates ? 'with' : 'none' })))
  }
  const title = editing ? 'Edit conversation' : 'New conversation'
  const ready = name.trim() !== '' && (editing !== null || chosen.length >= MIN_PEOPLE)
  return (
    <div className="backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <form className="dialog" role="dialog" aria-modal="true" aria-label={title} onSubmit={save}>
        <h1>{title}</h1>
        {!editing && (
          <>
            <p>Choose two or more people.</p>
            <div className="choices">
              {people.map((p) => (
                <button key={p.id} type="button" aria-pressed={members.includes(p.id)} onClick={() => toggle(p.id)}>
                  <Face person={p} size={34} />
                  <span>{p.name}<small>{p.repo} {p.role}</small></span>
                </button>
              ))}
            </div>
          </>
        )}
        <label htmlFor="conversation-name">Name</label>
        <input id="conversation-name" type="text" value={name} maxLength={80} onChange={(e) => setTypedName(e.target.value)} />
        {!editing && <label className="check"><input type="checkbox" checked={withUpdates} onChange={(e) => setWithUpdates(e.target.checked)} /> Include their updates</label>}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions">
          {editing && <button type="button" className="danger" onClick={() => void run(() => send('DELETE', `/api/conversations/${editing.id}`))}>Delete</button>}
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="submit" className="primary" disabled={!ready}>{editing ? 'Save' : 'Create conversation'}</button>
        </div>
      </form>
    </div>
  )
}
