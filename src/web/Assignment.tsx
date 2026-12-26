import { useId, useState } from 'react'
import type { FormEvent } from 'react'
import type { Assignment, Person } from '../shared/types.ts'
import { send } from './api.ts'

export function AssignmentFields({ value, isOptional = false, onChange }: { value: Assignment; isOptional?: boolean; onChange: (value: Assignment) => void }) {
  const id = useId()
  const note = isOptional && ' (optional)'
  return (
    <>
      <label htmlFor={`${id}-topic`}>Topic{note}</label>
      <input id={`${id}-topic`} type="text" value={value.topic} maxLength={60} placeholder="For example: Weather API" onChange={(e) => onChange({ ...value, topic: e.target.value })} />
      <label htmlFor={`${id}-text`}>Assignment{note}</label>
      <textarea id={`${id}-text`} rows={6} value={value.text} maxLength={4000} placeholder="Goal, limits, and what you expect as a result" onChange={(e) => onChange({ ...value, text: e.target.value })} />
    </>
  )
}

/** What the user wants from this person, apart from what the role says. */
export function AssignmentPart({ person, isLost, onSaved }: { person: Person; isLost: boolean; onSaved: () => Promise<void> }) {
  const { topic = '', text = '' } = person.assignment ?? {}
  const [draft, setDraft] = useState<Assignment | null>(null)
  const [error, setError] = useState<string | null>(null)
  const save = async (e: FormEvent) => {
    e.preventDefault()
    try {
      setError(null)
      await send('PATCH', `/api/people/${person.id}`, { assignment: draft! })
      setDraft(null)
      await onSaved()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  if (person.former && !text) return null
  return (
    <>
      <h2>Assignment</h2>
      {draft
        ? (
          <form className="edit-person" onSubmit={(e) => void save(e)}>
            <AssignmentFields value={draft} onChange={setDraft} />
            <small>{isLost ? 'A successor gets it.' : `${person.name} gets it with your next message that isn’t urgent.`}</small>
            <div className="actions">
              <button type="button" onClick={() => { setDraft(null); setError(null) }}>Cancel</button>
              <button type="submit" className="primary">Save assignment</button>
            </div>
            {error && <p className="error" role="alert">{error}</p>}
          </form>
        )
        : (
          <>
            {text ? <p className="assignment">{text}</p> : <p className="role">None.</p>}
            {text && <p className="role hint">{isLost ? 'A successor gets this assignment.' : `${person.name} gets this as your instruction. What ${person.name} can do is decided by the role.`}</p>}
            {!person.former && <button type="button" className="button" onClick={() => setDraft({ topic, text })}>{text || topic ? 'Change assignment' : 'Write an assignment'}</button>}
          </>
        )}
    </>
  )
}
