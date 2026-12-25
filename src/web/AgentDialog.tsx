import { useState } from 'react'
import type { FormEvent } from 'react'
import { portraitsFor, suggestName } from '../shared/portraits.ts'
import type { Person, Role, RunningAgent } from '../shared/types.ts'
import { addPerson, createRole } from './api.ts'
import { StatusTag } from './Consoles.tsx'
import { Modal } from './Modal.tsx'

const NEW_ROLE = '+'

interface Props { agent: RunningAgent; roles: Role[]; people: Person[]; onClose: () => void; onAdded: () => Promise<void> }

/** What is known about a running agent, and everything needed to add it, filled in already. */
export function AgentDialog({ agent, roles, people, onClose, onAdded }: Props) {
  const [chosenRole, setChosenRole] = useState('worker')
  const [newRole, setNewRole] = useState({ name: '', description: '' })
  const [photo, setPhoto] = useState<string | null>(null)
  const [typedName, setTypedName] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)

  const isNewRole = chosenRole === NEW_ROLE
  const role = isNewRole ? newRole.name.trim() : chosenRole
  const portraits = portraitsFor(role, people)
  const portrait = portraits.find((p) => p.photo === photo) ?? portraits[0]!
  const name = typedName ?? suggestName(portrait, role, agent.project)
  const add = async (e: FormEvent) => {
    e.preventDefault()
    setAdding(true)
    setError(null)
    try {
      if (isNewRole) {
        await createRole({ name: role, description: newRole.description.trim() })
        // It exists from now on, also when the next step fails.
        setChosenRole(role)
      }
      await addPerson({ sessionId: agent.sessionId, name, role, photo: portrait.photo })
      onClose()
      await onAdded()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setAdding(false)
    }
  }
  return (
    <Modal label="Agent details" className="dialog" onClose={onClose}>
      <form onSubmit={(e) => void add(e)}>
        <h1>Agent details</h1>
        <dl className="facts">
          <dt>Session</dt><dd>{agent.name}</dd>
          <dt>Folder</dt><dd><code>{agent.path}</code></dd>
          <dt>Works in</dt><dd>{agent.tool === 'pi' ? 'pi' : 'Claude Code'}</dd>
          <dt>Status</dt><dd><StatusTag status={agent.status} /></dd>
        </dl>
        <div className="portraits" role="radiogroup" aria-label="Photo">
          {portraits.map((p) => (
            <label key={p.photo}>
              <input type="radio" name="photo" aria-label={p.firstName} checked={p === portrait} onChange={() => setPhoto(p.photo)} />
              <img src={p.photo} alt="" width={60} height={60} />
            </label>
          ))}
        </div>
        <label htmlFor="agent-name">Name</label>
        <input id="agent-name" type="text" value={name} maxLength={80} onChange={(e) => setTypedName(e.target.value)} />
        <label htmlFor="agent-role">Role</label>
        <select id="agent-role" value={chosenRole} onChange={(e) => setChosenRole(e.target.value)}>
          {roles.map((r) => <option key={r.id} value={r.name}>{r.name}</option>)}
          {!isNewRole && !roles.some((r) => r.name === chosenRole) && <option value={chosenRole}>{chosenRole}</option>}
          <option value={NEW_ROLE}>New role…</option>
        </select>
        {isNewRole
          ? (
            <>
              <label htmlFor="new-role">Name of the new role</label>
              <input id="new-role" type="text" value={newRole.name} maxLength={40} onChange={(e) => setNewRole({ ...newRole, name: e.target.value })} />
              <label htmlFor="new-role-description">Description</label>
              <textarea id="new-role-description" rows={2} value={newRole.description} maxLength={500} onChange={(e) => setNewRole({ ...newRole, description: e.target.value })} />
            </>
          )
          : <p className="role hint">{roles.find((r) => r.name === role)?.description}</p>}
        <p className="role hint">EverTower reads its messages only after you add it.</p>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions">
          <button type="button" onClick={onClose}>Not now</button>
          <button type="submit" className="primary" disabled={adding || name.trim() === '' || role === ''}>{adding ? 'Adding…' : 'Add to EverTower'}</button>
        </div>
      </form>
    </Modal>
  )
}
