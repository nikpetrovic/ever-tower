import { useState } from 'react'
import type { FormEvent } from 'react'
import { isFixed, isSameRole } from '../shared/roles.ts'
import type { Person, Role } from '../shared/types.ts'
import { createRole, send } from './api.ts'
import { Modal } from './Modal.tsx'

interface FormProps { role: Role | null; onSave: (role: Omit<Role, 'id'>) => void; onCancel: () => void }

function RoleForm({ role, onSave, onCancel }: FormProps) {
  const [name, setName] = useState(role?.name ?? '')
  const [description, setDescription] = useState(role?.description ?? '')
  const save = (e: FormEvent) => {
    e.preventDefault()
    onSave({ name: name.trim(), description: description.trim() })
  }
  return (
    <form className="role-form" onSubmit={save}>
      <label htmlFor="role-name">Name</label>
      <input id="role-name" type="text" value={name} maxLength={40} disabled={role !== null && isFixed(role)} onChange={(e) => setName(e.target.value)} />
      <label htmlFor="role-description">Description</label>
      <textarea id="role-description" rows={3} value={description} maxLength={500} onChange={(e) => setDescription(e.target.value)} />
      <div className="actions">
        <button type="button" onClick={onCancel}>Cancel</button>
        <button type="submit" className="primary" disabled={name.trim() === ''}>Save</button>
      </div>
    </form>
  )
}

interface Props { roles: Role[]; people: Person[]; onClose: () => void; onSaved: () => Promise<void> }

export function RoleDialog({ roles, people, onClose, onSaved }: Props) {
  /** The role in the form: its id, "new" or none. */
  const [editing, setEditing] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const run = async (work: () => Promise<void>) => {
    try {
      setError(null)
      await work()
      setEditing(null)
      await onSaved()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  const cancel = () => { setEditing(null); setError(null) }
  return (
    <Modal label="Roles" className="dialog" onClose={onClose}>
      <h1>Roles</h1>
      <p>Choose one of these when you add an agent. The descriptions are for you: agents don’t get them.</p>
      <ul className="roles">
        {roles.map((r) => (
          <li key={r.id}>
            {editing === r.id
              ? <RoleForm role={r} onCancel={cancel} onSave={(next) => void run(() => send('PATCH', `/api/roles/${r.id}`, next))} />
              : (
                <>
                  <b>{r.name}</b>
                  <small>{people.filter((p) => isSameRole(p.role, r.name)).map((p) => p.name).join(', ') || 'Nobody yet'}</small>
                  <p>{r.description || 'No description yet.'}</p>
                  <button type="button" className="quiet" aria-label={`Edit ${r.name}`} onClick={() => { setEditing(r.id); setError(null) }}>Edit</button>
                  {!isFixed(r) && <button type="button" className="quiet" aria-label={`Delete ${r.name}`} onClick={() => void run(() => send('DELETE', `/api/roles/${r.id}`))}>Delete</button>}
                </>
              )}
          </li>
        ))}
      </ul>
      {editing === 'new' && <RoleForm role={null} onCancel={cancel} onSave={(role) => void run(() => createRole(role))} />}
      {error && <p className="error" role="alert">{error}</p>}
      {editing === null && (
        <div className="actions">
          <button type="button" onClick={() => { setEditing('new'); setError(null) }}>+ New role</button>
          <button type="button" className="primary" onClick={onClose}>Done</button>
        </div>
      )}
    </Modal>
  )
}
