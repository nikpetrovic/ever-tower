import { useState } from 'react'
import type { FormEvent } from 'react'
import { agentNameOf, isAuditor, isFixed, isSameRole, ROLE_ACCESS } from '../shared/roles.ts'
import type { RoleAccess } from '../shared/roles.ts'
import { readinessOf, toolsFor } from '../shared/roleTools.ts'
import type { Readiness } from '../shared/roleTools.ts'
import { TOOL_NAMES } from '../shared/tools.ts'
import type { Person, Place, Role, RoleInput } from '../shared/types.ts'
import { chooseFolder, createRole, send } from './api.ts'
import { FolderChoice } from './FolderChoice.tsx'
import { groupOf, matches, ROLE_GROUPS } from '../shared/roleGroups.ts'
import type { RoleGroup } from '../shared/roleGroups.ts'
import { Modal } from './Modal.tsx'
import { Face } from './people.tsx'
import { RoleIcon } from './RoleIcon.tsx'

interface FormProps { role: Role | null; /** Instructions can be written here, because there are none yet. */ canWrite: boolean; onSave: (role: RoleInput) => void; onCancel: () => void }

function RoleForm({ role, canWrite, onSave, onCancel }: FormProps) {
  const [name, setName] = useState(role?.name ?? '')
  const [description, setDescription] = useState(role?.description ?? '')
  const [instructions, setInstructions] = useState('')
  const [access, setAccess] = useState<RoleAccess>('web')
  const save = (e: FormEvent) => {
    e.preventDefault()
    onSave({ name: name.trim(), description: description.trim(), ...(instructions.trim() && { instructions: instructions.trim(), access }) })
  }
  return (
    <form className="role-form" onSubmit={save}>
      <label htmlFor="role-name">Name</label>
      <input id="role-name" type="text" value={name} maxLength={40} disabled={role !== null && isFixed(role)} onChange={(e) => setName(e.target.value)} />
      <label htmlFor="role-description">Description</label>
      <textarea id="role-description" rows={3} value={description} maxLength={500} onChange={(e) => setDescription(e.target.value)} />
      {canWrite && (
        <>
          <label htmlFor="role-instructions">Instructions</label>
          <textarea id="role-instructions" rows={8} value={instructions} maxLength={20000} placeholder="What the agent should do, how, and what it must never do" onChange={(e) => setInstructions(e.target.value)} />
          <label htmlFor="role-access">May</label>
          <select id="role-access" value={access} onChange={(e) => setAccess(e.target.value as RoleAccess)}>
            {Object.entries(ROLE_ACCESS).map(([key, { label }]) => <option key={key} value={key}>{label}</option>)}
          </select>
          <p className="role hint">Without instructions, nobody can get this role yet.</p>
        </>
      )}
      <div className="actions">
        <button type="button" onClick={onCancel}>Cancel</button>
        <button type="submit" className="primary" disabled={name.trim() === ''}>Save</button>
      </div>
    </form>
  )
}

/** Where own roles are saved, and how to have them somewhere else. */
function OwnFolder({ dir }: { dir: string }) {
  const [isChoosing, setChoosing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<{ text: string; isError: boolean } | null>(null)
  const save = async (chosen: string) => {
    setBusy(true)
    try {
      const { restarts } = await chooseFolder('roles', chosen)
      setChoosing(false)
      setSaid({ text: `Saved. ${restarts ? 'EverTower restarts.' : 'Restart EverTower.'} Then run “npm run setup” once, so that all your agents find your roles there. Files in the old folder stay where they are.`, isError: false })
    } catch (e) {
      setSaid({ text: e instanceof Error ? e.message : String(e), isError: true })
    } finally {
      setBusy(false)
    }
  }
  return (
    <footer>
      {isChoosing
        ? <FolderChoice tool="roles" from={dir} busy={busy} onChoose={(d) => void save(d)} onCancel={() => { setChoosing(false); setSaid(null) }} />
        : <p>Your own roles are saved in <code>{dir}</code> <button type="button" className="quiet" onClick={() => { setSaid(null); setChoosing(true) }}>Change folder</button></p>}
      {said && <p className={said.isError ? 'error' : 'role'} role={said.isError ? 'alert' : 'status'}>{said.text}</p>}
    </footer>
  )
}

const TINTS: Record<RoleGroup, string> = { 'Build and coordinate': 'tint-build', 'Research and write': 'tint-write', 'Review and check': 'tint-check', 'Your own roles': 'tint-own' }

const FOR_TOOL = { ready: 'ready', setup: 'needs the setup once', workersOnly: 'agents there can only be workers for now' } as const

/** Which agents on this computer can have a role, whatever they work in. */
function ToolsOf({ role, places }: { role: Role; places: Place[] | undefined }) {
  const tools = toolsFor(role, places)
  const needsClaude = tools.some((t) => t.tool === 'claude' && t.state === 'setup')
  return (
    <>
      <h3>Agents on this computer</h3>
      {tools.length === 0 && <p className="role">No program for agents was found here. Look under “Agents on this computer” in the menu.</p>}
      <ul className="role-tools">{tools.map(({ tool, state }) => <li key={tool} className={state === 'ready' ? 'role-ready' : undefined}>{TOOL_NAMES[tool]}: {FOR_TOOL[state]}</li>)}</ul>
      {needsClaude && role.setupProblem && <p className="role">The setup can’t do it yet: {role.setupProblem}</p>}
      {tools.some((t) => t.state === 'setup') && <><p className="role">{needsClaude && role.setupProblem ? 'After that, run' : 'Run'} this in the <code>ever-tower</code> folder. It only adds what is missing:</p><pre><code>npm run setup</code></pre></>}
    </>
  )
}

interface DetailsProps { places: Place[] | undefined; role: Role; people: Person[]; canWrite: boolean; onEdit: () => void; onDelete: () => void }

function Details({ places, role, people, canWrite, onEdit, onDelete }: DetailsProps) {
  const { name, description, file, source } = role
  return (
    <>
      <div className="role-head"><span className="role-badge"><RoleIcon role={name} size={40} /></span><h2>{name}</h2></div>
      <p>{description || 'No description yet.'}</p>
      <h3>Who has it</h3>
      {people.length > 0 ? <ul className="role-people">{people.map((p) => <li key={p.id}><Face person={p} size={30} /> {p.name}</li>)}</ul> : <p className="role">Nobody yet</p>}
      <h3>Instructions</h3>
      {file === null && <p className="error">No instructions yet, so nobody can get this role. {canWrite ? 'Write some here, or create' : 'Create'} ~/.claude/agents/{agentNameOf(name)}.md</p>}
      {file === null && canWrite && <button type="button" className="new-agents" onClick={onEdit}>Write instructions</button>}
      {file && <p className="role"><code>{file}</code></p>}
      {source === 'included' && <p className="role">Comes with EverTower.</p>}
      {source === 'own' && <p className="role">Your own role. Edit the file to change the instructions. It stays when you delete the role here.</p>}
      {file && isAuditor(name) && !source && <p className="role">Comes with EverTower and runs from its folder.</p>}
      {file === undefined && <p className="role">A standard agent. It needs no instructions.</p>}
      {file && <ToolsOf role={role} places={places} />}
      <div className="role-actions">
        <button type="button" className="quiet" aria-label={`Edit ${name}`} onClick={onEdit}>Edit</button>
        {!isFixed(role) && <button type="button" className="quiet" aria-label={`Delete ${name}`} onClick={onDelete}>Delete</button>}
      </div>
    </>
  )
}

const READINESS: Record<Readiness, string> = { ready: 'Ready', needsInstructions: 'Needs instructions', needsSetup: 'Needs setup', noTool: 'No agent for it here' }

interface CardProps { readiness: Readiness; role: Role; people: Person[]; isChosen: boolean; onChoose: () => void }

const Card = ({ readiness, role: { name, description }, people, isChosen, onChoose }: CardProps) => (
  <li>
    <button type="button" className="role-card" aria-pressed={isChosen} aria-label={name} onClick={onChoose}>
      <span className="role-badge"><RoleIcon role={name} size={28} /></span>
      <span className="role-text"><b>{name}</b><small>{description || 'No description yet.'}</small></span>
      <span className="role-foot">
        <span className={readiness === 'ready' ? 'role-ready' : 'role-missing'}>{READINESS[readiness]}</span>
        <span className="role-faces">{people.slice(0, 3).map((p) => <img key={p.id} src={p.photo} alt="" width={22} height={22} />)}{people.length > 3 && `+${people.length - 3}`}</span>
      </span>
    </button>
  </li>
)

interface Props { places?: Place[] | undefined; roles: Role[]; people: Person[]; /** Missing when own roles have no folder. */ rolesDir?: string | undefined; onClose: () => void; onSaved: () => Promise<void> }

/** All roles as cards, in groups. The chosen one is beside them. */
export function RoleDialog({ places, roles, people, rolesDir, onClose, onSaved }: Props) {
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
    ? <><h2>New role</h2><RoleForm key="new" role={null} canWrite={rolesDir !== undefined} onCancel={() => edit(null)} onSave={(role) => void run(() => createRole(role))} /></>
    : chosen && editing === chosen.id
      ? <><h2>Edit {chosen.name}</h2><RoleForm key={chosen.id} role={chosen} canWrite={rolesDir !== undefined && chosen.file === null} onCancel={() => edit(null)} onSave={(next) => void run(() => send('PATCH', `/api/roles/${chosen.id}`, next))} /></>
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
              <ul>{members.map((r) => <Card readiness={readinessOf(r, places)} key={r.id} role={r} people={having(r)} isChosen={editing !== 'new' && r.id === chosen?.id} onChoose={() => { setChosenId(r.id); edit(null) }} />)}</ul>
            </section>
          ))}
          {groups.length === 0 && <p className="role">No role matches “{search}”.</p>}
        </div>
        <section className={`role-details ${chosen && editing !== 'new' ? TINTS[groupOf(chosen)] : 'tint-own'}`} aria-label="Chosen role">
          {form ?? (chosen && <Details places={places} role={chosen} canWrite={rolesDir !== undefined} people={having(chosen)} onEdit={() => edit(chosen.id)} onDelete={() => void run(() => send('DELETE', `/api/roles/${chosen.id}`))} />)}
          {error && <p className="error" role="alert">{error}</p>}
        </section>
      </div>
      {rolesDir !== undefined && <OwnFolder dir={rolesDir} />}
    </Modal>
  )
}
