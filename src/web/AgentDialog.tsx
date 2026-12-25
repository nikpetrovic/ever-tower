import { useState } from 'react'
import type { FormEvent } from 'react'
import { portraitsFor, ROLES, suggestName } from '../shared/portraits.ts'
import type { Person, RunningAgent } from '../shared/types.ts'
import { addPerson } from './api.ts'
import { StatusTag } from './Consoles.tsx'
import { Modal } from './Modal.tsx'

interface Props { agent: RunningAgent; people: Person[]; onClose: () => void; onAdded: () => Promise<void> }

/** What is known about a running agent, and everything needed to add it, filled in already. */
export function AgentDialog({ agent, people, onClose, onAdded }: Props) {
  const [role, setRole] = useState('worker')
  const [photo, setPhoto] = useState<string | null>(null)
  const [typedName, setTypedName] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)

  const portraits = portraitsFor(role, people)
  const portrait = portraits.find((p) => p.photo === photo) ?? portraits[0]!
  const name = typedName ?? suggestName(portrait, role, agent.project)
  const add = async (e: FormEvent) => {
    e.preventDefault()
    setAdding(true)
    setError(null)
    try {
      await addPerson({ sessionId: agent.sessionId, name, role: role.trim(), photo: portrait.photo })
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
        <input id="agent-role" type="text" list="agent-roles" value={role} maxLength={40} onChange={(e) => setRole(e.target.value)} />
        <datalist id="agent-roles">{ROLES.map((r) => <option key={r} value={r} />)}</datalist>
        <p className="role hint">EverTower reads its messages only after you add it.</p>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions">
          <button type="button" onClick={onClose}>Not now</button>
          <button type="submit" className="primary" disabled={adding || name.trim() === '' || role.trim() === ''}>{adding ? 'Adding…' : 'Add to EverTower'}</button>
        </div>
      </form>
    </Modal>
  )
}
