import { Dropdown } from './Dropdown.tsx'
import { roleOption, tintOf } from './PersonWindow.tsx'
import { RoleIcon } from './RoleIcon.tsx'
import { useContext, Fragment, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { jobOf, profileOf } from '../shared/profile.ts'
import { isLead } from '../shared/lead.ts'
import { isSameRole } from '../shared/roles.ts'
import { TOOL_NAMES } from '../shared/tools.ts'
import type { Console, Item, Obstacle, Person, PersonState, Role, WorkflowState } from '../shared/types.ts'
import { leads, whenText } from '../shared/workflows.ts'
import { Refusal, send, sendPhoto } from './api.ts'
import { AssignmentPart } from './Assignment.tsx'
import { StartAgent } from './StartAgent.tsx'
import { ChatButton } from './ChatButton.tsx'
import { Consoles } from './Consoles.tsx'
import { ClosedSessions } from './Duplicates.tsx'
import { MessageText } from './MessageText.tsx'
import { Command, ObstacleBox, RoleOff } from './Obstacle.tsx'
import { DirectoryContext, Face, formatDay, Reincarnated } from './people.tsx'
import { RoleChange } from './RoleChange.tsx'
import { ResizablePanel } from './ResizablePanel.tsx'

const date = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' })

interface Props {
  person: Person; roles: Role[]; state: PersonState; items: Item[]
  /** Why they can't write to the others now. */
  cantWrite?: string | undefined
  onClose: () => void; onSaved: () => Promise<void>; onChat: (person: Person) => Promise<void>; onOnlyFrom: (personId: string) => void
  /** The user says that an open session isn't this person's. */
  onSomeoneElse: (console: Console) => void
  /** Missing when nobody can be started from here. */
  onSuccessor?: (() => void) | undefined
  /** Opens the window in which the user confirms it. */
  onReplace?: (() => void) | undefined
  /** Of all projects. */
  workflows?: WorkflowState[] | undefined
  onWorkflows?: () => void
}

function EditPerson({ person, roles, onSaved }: { person: Person; roles: Role[]; onSaved: () => Promise<void> }) {
  const [name, setName] = useState(person.name)
  const [character, setCharacter] = useState(person.character ?? '')
  const [error, setError] = useState<string | null>(null)
  const [obstacle, setObstacle] = useState<Obstacle | null>(null)
  const run = async (work: () => Promise<void>) => {
    try {
      setError(null)
      setObstacle(null)
      await work()
      await onSaved()
    } catch (e) {
      if (e instanceof Refusal && e.obstacle) return setObstacle(e.obstacle)
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  const saveName = (e: FormEvent) => {
    e.preventDefault()
    void run(() => send('PATCH', `/api/people/${person.id}`, { name }))
  }
  return (
    <form className="edit-person" onSubmit={saveName}>
      <label htmlFor="person-name">Name</label>
      <div className="inline">
        <input id="person-name" type="text" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="button" disabled={name.trim() === ''}>Save name</button>
      </div>
      <label htmlFor="person-character">Character</label>
      <textarea id="person-character" rows={3} value={character} maxLength={200} onChange={(e) => setCharacter(e.target.value)} />
      <button type="button" className="button" disabled={character.trim() === ''} onClick={() => void run(() => send('PATCH', `/api/people/${person.id}`, { character: character.trim() }))}>Save character</button>
      <small>How {person.name} talks when it isn’t about work</small>
      <label htmlFor="person-photo">Photo</label>
      <input id="person-photo" type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => {
        const file = e.target.files?.[0]
        if (file) void run(() => sendPhoto(person.id, file))
      }} />
      <small>JPEG, PNG or WebP, up to 2 MB</small>
      {person.added && (
        <>
          <label htmlFor="person-role">Role</label>
          <Dropdown id="person-role" value={person.role} options={roles.map((r) => roleOption(r.name))} onChange={(role) => void run(() => send('PATCH', `/api/people/${person.id}`, { role }))} />
          {obstacle && <ObstacleBox obstacle={obstacle} />}
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  )
}

/** Who helps this worker, in the workflow that counts by default. */
const HelpersPart = ({ workflow, onOpen }: { workflow: WorkflowState | undefined; onOpen: () => void }) => {
  const helpers = workflow?.steps.filter((s) => !leads(s.role)) ?? []
  return (
    <section className="profile-helpers" aria-label="Helpers">
      <h2>Helpers</h2>
      {helpers.length > 0 ? <ul>{helpers.map((s) => <li key={s.id} className={tintOf(s.role)}><span className="option-icon"><RoleIcon role={s.role} size={18} /></span><span>{s.role} <small>{s.obstacle ? 'Can’t be started at the moment' : whenText(s.when)}</small></span></li>)}</ul> : <p className="role">None. Works alone.</p>}
      <button type="button" className="quiet" onClick={onOpen}>{workflow ? 'Open workflows' : 'Add a workflow'}</button>
    </section>
  )
}

export function Profile({ person, roles, state, items, onClose, onSaved, onChat, onOnlyFrom, onSomeoneElse, onSuccessor, onReplace, workflows = [], onWorkflows, cantWrite }: Props) {
  const { showSessions } = useContext(DirectoryContext)
  const [editing, setEditing] = useState(false)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  const [error, setError] = useState<string | null>(null)
  const remove = () => send('DELETE', `/api/people/${person.id}`).then(() => { onClose(); return onSaved() }).catch((e: Error) => setError(e.message))
  const description = roles.find((r) => isSameRole(r.name, person.role))?.description
  const { now, earlier } = profileOf(person.id, items, state)
  return (
    <ResizablePanel className="profile" label={`Profile of ${person.name}`}>
      <button type="button" className="close" aria-label="Close" onClick={onClose}>×</button>
      <div className="profile-body">
        <Face person={person} size={96} />
        <h1>{person.name}</h1>
        <p className="role">{jobOf(person)} <Reincarnated person={person} />{state.roleProblem && <RoleOff />}</p>
        {!person.former && <ChatButton person={person} onChat={onChat} />}
        <StartAgent person={person} state={state} onSaved={onSaved} />
        {person.tookOver && <p className="role hint">Took over from {person.tookOver.name} on {formatDay(person.tookOver.at)}, and doesn’t know what {person.tookOver.name} did or said.</p>}
        {person.former && <p className="role hint">{person.former.replaced ? 'You have replaced this agent.' : 'Couldn’t come back.'} {person.former.name} took over on {formatDay(person.former.at)}. Earlier messages stay here.</p>}
        {person.replaces && <p className="role hint">Also does the work of {person.replaces.map((r) => `${r.name} (since ${formatDay(r.at)})`).join(' and ')}.</p>}
        {state.canMeetSuccessor && onSuccessor && <button type="button" className="button" onClick={onSuccessor}>Meet a successor</button>}
        {state.lost && <ObstacleBox obstacle={state.lost} />}
        {state.roleProblem && <><p className="error">{person.name} gets no messages until this is solved.</p><ObstacleBox obstacle={state.roleProblem} /></>}
        {state.guarded && <p className="role hint"><b>Checked:</b> pi asks you before {person.name} changes other projects, pushes or merges.{!state.guarded.safeGuard && ' The add-on safe-guard wasn’t found, so nothing asks before deleting or installing.'}</p>}
        {cantWrite && <section className="role-change" aria-label="Messages to other agents"><h2>Can’t write to every agent yet</h2><p>{cantWrite}</p></section>}
        {state.roleUpdate && <RoleChange person={person} update={state.roleUpdate} onSaved={onSaved} />}
        {description && <p className="role hint">{description}</p>}
        {person.character && <p className="role hint"><b>Character:</b> {person.character}</p>}
        <AssignmentPart person={person} isLost={state.lost !== undefined} onSaved={onSaved} />
        {leads(person.role) && !person.former && !person.candidate && onWorkflows && <HelpersPart workflow={workflows.find((w) => w.repo === person.repo && w.isDefault && Boolean(w.lead) === isLead(person.role))} onOpen={onWorkflows} />}
        {!person.former && <><h2>Now</h2><MessageText text={now} /></>}
        {state.sessions.length > 0 && (
          <>
            <h2>{state.sessions.length > 1 ? 'Open sessions' : 'Open session'}</h2>
            {state.sessions.length > 1 && showSessions && <button type="button" className="button" onClick={() => showSessions(person.id)}>Choose which one stays</button>}
            {state.consoles ? <Consoles consoles={state.consoles} state={state} onSomeoneElse={onSomeoneElse} /> : <ul>{state.sessions.map((s, i) => <li key={i}>{s}</li>)}</ul>}
          </>
        )}
        <ClosedSessions person={person} />
        {state.restart && (
          <>
            <h2>{person.tool ? `How to start ${person.name} again` : `Start ${person.name} in a terminal`}</h2>
            <p>When the session is closed, run this in a terminal. It keeps the role and the history. Other commands start a new session, which remembers nothing.</p>
            <Command text={state.restart} />
          </>
        )}
        {state.elsewhere?.map((e) => (
          <Fragment key={e.tool}>
            <h2>Earlier session in {TOOL_NAMES[e.tool]}</h2>
            {'restart' in e
              ? <><p>{person.name} works in {TOOL_NAMES[person.tool ?? 'claude']} now. This opens the old session, which knows nothing of what happened since.</p><Command text={e.restart} /></>
              : <p>It can’t be opened with the role {person.role} now. {e.problem}</p>}
          </Fragment>
        ))}
        <div className="profile-actions">
          <button type="button" className="button" onClick={() => onOnlyFrom(person.id)}>Show only messages from {person.name}</button>
          {!person.former && <button type="button" className="quiet" aria-expanded={editing} onClick={() => setEditing(!editing)}>Edit profile</button>}
          {onReplace && !person.former && !person.candidate && <button type="button" className="quiet" onClick={onReplace}>Replace</button>}
          {person.added && !person.former && <button type="button" className="quiet" onClick={() => void remove()}>Remove from EverTower</button>}
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        {editing && <EditPerson person={person} roles={roles} onSaved={onSaved} />}
        <h2>Earlier</h2>
        {earlier.length === 0 && <p className="role">Nothing yet.</p>}
        <ol className="earlier">
          {earlier.map((e, i) => <li key={i}><time dateTime={e.at}>{date.format(new Date(e.at))}</time><MessageText text={e.text} /></li>)}
        </ol>
      </div>
    </ResizablePanel>
  )
}
