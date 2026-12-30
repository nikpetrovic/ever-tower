import { useState } from 'react'
import type { FormEvent } from 'react'
import { agentNameOf, isAuditor, isFixed, isSameRole } from '../shared/roles.ts'
import type { Person, Role } from '../shared/types.ts'
import { createRole, send } from './api.ts'
import { groupOf, matches, ROLE_GROUPS } from '../shared/roleGroups.ts'
import type { RoleGroup } from '../shared/roleGroups.ts'
import { Modal } from './Modal.tsx'
import { Face } from './people.tsx'
import { RoleIcon } from './RoleIcon.tsx'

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

const TINTS: Record<RoleGroup, string> = { 'Build and coordinate': 'tint-build', 'Research and write': 'tint-write', 'Review and check': 'tint-check', 'Your own roles': 'tint-own' }

interface DetailsProps { role: Role; people: Person[]; onEdit: () => void; onDelete: () => void }

function Details({ role, people, onEdit, onDelete }: DetailsProps) {
  const { name, description, file } = role
  return (
    <>
      <div className="role-head"><span className="role-badge"><RoleIcon role={name} size={40} /></span><h2>{name}</h2></div>
      <p>{description || 'No description yet.'}</p>
      <h3>Who has it</h3>
      {people.length > 0 ? <ul className="role-people">{people.map((p) => <li key={p.id}><Face person={p} size={30} /> {p.name}</li>)}</ul> : <p className="role">Nobody yet</p>}
      <h3>Instructions</h3>
      {file === null && <p className="error">No instructions yet, so nobody can get this role. Create ~/.claude/agents/{agentNameOf(name)}.md</p>}
      {file && <p className="role"><code>{file}</code></p>}
      {file && isAuditor(name) && <p className="role">Comes with EverTower and runs from its folder.</p>}
      {file === undefined && <p className="role">A standard agent. It needs no instructions.</p>}
      <div className="role-actions">
        <button type="button" className="quiet" aria-label={`Edit ${name}`} onClick={onEdit}>Edit</button>
        {!isFixed(role) && <button type="button" className="quiet" aria-label={`Delete ${name}`} onClick={onDelete}>Delete</button>}
      </div>
    </>
  )
}

interface CardProps { role: Role; people: Person[]; isChosen: boolean; onChoose: () => void }

const Card = ({ role: { name, description, file }, people, isChosen, onChoose }: CardProps) => (
  <li>
    <button type="button" className="role-card" aria-pressed={isChosen} aria-label={name} onClick={onChoose}>
      <span className="role-badge"><RoleIcon role={name} size={28} /></span>
      <span className="role-text"><b>{name}</b><small>{description || 'No description yet.'}</small></span>
      <span className="role-foot">
        {file === null ? <span className="role-missing">Needs instructions</span> : <span className="role-ready">Ready</span>}
        <span className="role-faces">{people.slice(0, 3).map((p) => <img key={p.id} src={p.photo} alt="" width={22} height={22} />)}{people.length > 3 && `+${people.length - 3}`}</span>
      </span>
    </button>
  </li>
)

interface Props { roles: Role[]; people: Person[]; onClose: () => void; onSaved: () => Promise<void> }

/** All roles as cards, in groups. The chosen one is beside them. */
export function RoleDialog({ roles, people, onClose, onSaved }: Props) {
  const [search, setSearch] = useState('')
  const [chosenId, setChosenId] = useState<string | null>(null)
  /** The role in the form: its id, "new" or none. */
  const [editing, setEditing] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const having = (role: Role) => people.filter((p) => isSameRole(p.role, role.name))
  const found = roles.filter((r) => matches(r, having(r).map((p) => p.name), search))
  const groups = ROLE_GROUPS.map((group) => ({ group, members: found.filter((r) => groupOf(r) === group) })).filter((g) => g.members.length > 0)
  const chosen = found.find((r) => r.id === chosenId) ?? groups[0]?.members[0]
  const edit = (id: string | null) => { setEditing(id); setError(null) }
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
  const form = editing === 'new'
    ? <><h2>New role</h2><RoleForm key="new" role={null} onCancel={() => edit(null)} onSave={(role) => void run(() => createRole(role))} /></>
    : chosen && editing === chosen.id
      ? <><h2>Edit {chosen.name}</h2><RoleForm key={chosen.id} role={chosen} onCancel={() => edit(null)} onSave={(next) => void run(() => send('PATCH', `/api/roles/${chosen.id}`, next))} /></>
      : null
  return (
    <Modal label="Roles" className="dialog role-window" onClose={onClose}>
      <header>
        <h1>Roles</h1>
        <input type="search" aria-label="Search roles" placeholder="Search by name, task or person" value={search} onChange={(e) => { setSearch(e.target.value); edit(null) }} />
        <button type="button" className="new-agents" onClick={() => edit('new')}>+ New role</button>
        <button type="button" className="button" onClick={onClose}>Done</button>
      </header>
      <div className="role-panes">
        <div className="role-groups">
          {groups.map(({ group, members }) => (
            <section key={group} className={`role-group ${TINTS[group]}`} aria-label={group}>
              <h2>{group}</h2>
              <ul>{members.map((r) => <Card key={r.id} role={r} people={having(r)} isChosen={editing !== 'new' && r.id === chosen?.id} onChoose={() => { setChosenId(r.id); edit(null) }} />)}</ul>
            </section>
          ))}
          {groups.length === 0 && <p className="role">No role matches “{search}”.</p>}
        </div>
        <section className={`role-details ${chosen && editing !== 'new' ? TINTS[groupOf(chosen)] : 'tint-own'}`} aria-label="Chosen role">
          {form ?? (chosen && <Details role={chosen} people={having(chosen)} onEdit={() => edit(chosen.id)} onDelete={() => void run(() => send('DELETE', `/api/roles/${chosen.id}`))} />)}
          {error && <p className="error" role="alert">{error}</p>}
        </section>
      </div>
    </Modal>
  )
}
