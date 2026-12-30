import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { agentNameOf, isFixed, isSameRole, ROLE_ACCESS } from '../shared/roles.ts'
import type { RoleAccess } from '../shared/roles.ts'
import { readinessOf, toolsFor } from '../shared/roleTools.ts'
import type { Readiness } from '../shared/roleTools.ts'
import { TOOL_NAMES } from '../shared/tools.ts'
import type { Person, Place, Role, RoleInput } from '../shared/types.ts'
import { canBeReplaced, canBeUsed, combined } from '../shared/importChoices.ts'
import type { RoleContent, RoleDetails } from '../shared/imports.ts'
import type { Tool } from '../shared/tools.ts'
import { createRole, loadRoleDetails, send } from './api.ts'
import { FolderFooter } from './FolderFooter.tsx'
import { MergeFields } from './MergeFields.tsx'
import type { MergeResult } from './MergeFields.tsx'
import { Changes, RoleFields, UsedBy } from './RoleFields.tsx'
import { groupOf, matches, ROLE_GROUPS } from '../shared/roleGroups.ts'
import type { RoleGroup } from '../shared/roleGroups.ts'
import { Modal } from './Modal.tsx'
import { Face } from './people.tsx'
import { Dropdown } from './Dropdown.tsx'
import { roleOption, TINTS } from './PersonWindow.tsx'
import { RoleIcon } from './RoleIcon.tsx'

const day = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' })
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))
const replacementOf = ({ id, print }: RoleDetails, { description, instructions, tools }: RoleContent) => ({ id, before: print, description, instructions, tools })
const saveRoles = (create: RoleContent[], replace: ReturnType<typeof replacementOf>[]) => send('POST', '/api/imports/roles', { create, replace })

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
          <Dropdown id="role-access" value={access} options={Object.entries(ROLE_ACCESS).map(([value, { label }]) => ({ value, label }))} onChange={(next) => setAccess(next as RoleAccess)} />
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

/** Changes the instructions of an own role. */
function InstructionsForm({ id, onSaved, onCancel }: { id: string; onSaved: () => Promise<void>; onCancel: () => void }) {
  const [details, setDetails] = useState<RoleDetails | null>(null)
  const [content, setContent] = useState<RoleContent | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let isGone = false
    loadRoleDetails(id).then((d) => { if (!isGone) { setDetails(d); setContent(d) } }, (e: unknown) => { if (!isGone) setError(messageOf(e)) })
    return () => { isGone = true }
  }, [id])
  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (!details || !content) return
    setBusy(true)
    try {
      await saveRoles([], [replacementOf(details, content)])
      await onSaved()
    } catch (e) {
      setError(messageOf(e))
      setBusy(false)
    }
  }
  return (
    <form className="role-form" onSubmit={(e) => void save(e)}>
      {details && content && <>
        <RoleFields content={content} canRename={false} onChange={setContent} />
        <Changes before={details.instructions} after={content.instructions} />
        <UsedBy details={details} />
        {details.versions.length > 0 && <section className="role-versions"><h3>Earlier versions</h3><ul>{details.versions.map((v) => <li key={v.id}>{day.format(new Date(v.at))} <button type="button" className="quiet" onClick={() => setContent({ ...v, name: details.name })}>Put into the fields</button></li>)}</ul></section>}
      </>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button type="button" onClick={onCancel}>Cancel</button>
        <button type="submit" className="primary" disabled={busy || !content?.instructions.trim()}>Save</button>
      </div>
    </form>
  )
}

/** Makes one role of two that are already here. */
function MergeForm({ role, roles, ai, onSaved, onCancel }: { role: Role; roles: Role[]; ai: Tool | null; onSaved: () => Promise<void>; onCancel: () => void }) {
  const [pair, setPair] = useState<{ a: RoleDetails; b: RoleDetails } | null>(null)
  const [result, setResult] = useState<MergeResult | null>(null)
  const [other, setOther] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const wanted = useRef('')
  const choose = async (id: string) => {
    wanted.current = id
    setOther(id)
    setPair(null)
    setError(null)
    try {
      const [a, b] = await Promise.all([loadRoleDetails(role.id), loadRoleDetails(id)])
      if (wanted.current !== id) return
      setPair({ a, b })
      setResult({ content: combined(a, b), into: 'new', contradictions: [] })
    } catch (e) {
      if (wanted.current === id) setError(messageOf(e))
    }
  }
  // Only one of them can be the one that changes: the chosen one first.
  const target = pair && (pair.a.canChange ? pair.a : pair.b)
  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (!target || !result) return
    setBusy(true)
    try {
      await (result.into === 'new' ? saveRoles([result.content], []) : saveRoles([], [replacementOf(target, result.content)]))
      await onSaved()
    } catch (e) {
      setError(messageOf(e))
      setBusy(false)
    }
  }
  return (
    <form className="role-form" onSubmit={(e) => void save(e)}>
      <label htmlFor="merge-with">With</label>
      <Dropdown id="merge-with" placeholder="Choose a role" value={other} options={canBeUsed(roles).filter((r) => r.id !== role.id).map((r) => ({ ...roleOption(r.name), value: r.id }))} onChange={(id) => void choose(id)} />
      {pair && result && <MergeFields key={other} a={pair.a} b={pair.b} details={target} ai={ai} result={result} onChange={setResult} />}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button type="button" onClick={onCancel}>Cancel</button>
        <button type="submit" className="primary" disabled={busy || !pair || !result?.content.name.trim() || !result.content.instructions.trim()}>Save</button>
      </div>
    </form>
  )
}

const FOR_TOOL = { ready: 'ready', setup: 'needs the setup once', no: 'not possible' } as const

/** Which agents on this computer can have a role, whatever they work in. */
function ToolsOf({ role, places }: { role: Role; places: Place[] | undefined }) {
  const tools = toolsFor(role, places)
  const needsClaude = tools.some((t) => t.tool === 'claude' && t.state === 'setup')
  return (
    <>
      <h3>Agents on this computer</h3>
      {tools.length === 0 && <p className="role">No program for agents was found here. Look under “Agents on this computer” in the menu.</p>}
      <ul className="role-tools">{tools.map(({ tool, state, note }) => <li key={tool} className={state === 'ready' ? 'role-ready' : undefined}>{TOOL_NAMES[tool]}: {FOR_TOOL[state]}{note && <small>{note}</small>}</li>)}</ul>
      {needsClaude && role.setupProblem && <p className="role">The setup can’t do it yet: {role.setupProblem}</p>}
      {tools.some((t) => t.state === 'setup') && <><p className="role">{needsClaude && role.setupProblem ? 'After that, run' : 'Run'} this in the <code>ever-tower</code> folder. It only adds what is missing:</p><pre><code>npm run setup</code></pre></>}
    </>
  )
}

interface DetailsProps { places: Place[] | undefined; role: Role; people: Person[]; canWrite: boolean; /** Missing when it isn't possible. */ onInstructions?: (() => void) | undefined; onMerge?: (() => void) | undefined; onEdit: () => void; onDelete: () => void }

function Details({ places, role, people, canWrite, onInstructions, onMerge, onEdit, onDelete }: DetailsProps) {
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
      {source === 'own' && <p className="role">Your own role. The file stays when you delete the role here.</p>}
      {file === undefined && <p className="role">A standard agent. It needs no instructions.</p>}
      {file && <ToolsOf role={role} places={places} />}
      <div className="role-actions">
        {onInstructions && <button type="button" className="quiet" onClick={onInstructions}>Change instructions</button>}
        {onMerge && <button type="button" className="quiet" onClick={onMerge}>Merge with another role</button>}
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

interface Props { /** Who would combine instructions. */ ai?: Tool | null; canMerge?: boolean; places?: Place[] | undefined; roles: Role[]; people: Person[]; /** Missing when own roles have no folder. */ rolesDir?: string | undefined; onClose: () => void; onSaved: () => Promise<void> }

/** All roles as cards, in groups. The chosen one is beside them. */
export function RoleDialog({ ai = null, canMerge = false, places, roles, people, rolesDir, onClose, onSaved }: Props) {
  const [search, setSearch] = useState('')
  const [chosenId, setChosenId] = useState<string | null>(null)
  /** The role in the form: its id, "new" or none. */
  const [editing, setEditing] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const having = (role: Role) => people.filter((p) => isSameRole(p.role, role.name))
  const found = roles.filter((r) => matches(r, having(r).map((p) => p.name), search))
  const groups = ROLE_GROUPS.map((group) => ({ group, members: found.filter((r) => groupOf(r) === group) })).filter((g) => g.members.length > 0)
  const chosen = found.find((r) => r.id === chosenId) ?? groups[0]?.members[0]
  const [work, setWork] = useState<'instructions' | 'merge' | null>(null)
  const edit = (id: string | null) => { setEditing(id); setWork(null); setError(null) }
  const finished = async () => { setWork(null); await onSaved() }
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
      : chosen && work === 'instructions' ? <><h2>Instructions of {chosen.name}</h2><InstructionsForm key={chosen.id} id={chosen.id} onCancel={() => setWork(null)} onSaved={finished} /></>
        : chosen && work === 'merge' ? <><h2>Merge {chosen.name}</h2><MergeForm key={chosen.id} role={chosen} roles={roles} ai={ai} onCancel={() => setWork(null)} onSaved={finished} /></>
          : null
  return (
    <Modal label="Roles" className="dialog role-window" onClose={onClose}>
      <header>
        <h1>Roles</h1>
        <input type="search" aria-label="Search roles" placeholder="Search by name, task or person" value={search} onChange={(e) => { setSearch(e.target.value); edit(null) }} />
        <button type="button" className="new-agents" onClick={() => edit('new')}>+ New role</button>
        <button type="button" className="button" onClick={onClose}>Done</button>
      </header>
      <div className={work ? 'role-panes working' : 'role-panes'}>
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
          {form ?? (chosen && <Details places={places} role={chosen} canWrite={rolesDir !== undefined} people={having(chosen)} onInstructions={canMerge && canBeReplaced([chosen]).length > 0 ? () => setWork('instructions') : undefined} onMerge={canMerge && rolesDir !== undefined && canBeUsed([chosen]).length > 0 ? () => setWork('merge') : undefined} onEdit={() => edit(chosen.id)} onDelete={() => void run(() => send('DELETE', `/api/roles/${chosen.id}`))} />)}
          {error && <p className="error" role="alert">{error}</p>}
        </section>
      </div>
      {rolesDir !== undefined && <FolderFooter kind="roles" dir={rolesDir} text="Your own roles are saved in" then="Then run “npm run setup” once, so that all your agents find your roles there." />}
    </Modal>
  )
}
