import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { isManIn, isUploaded, portraitsFor, suggestName } from '../shared/portraits.ts'
import type { Tool } from '../shared/tools.ts'
import type { GroupState } from '../shared/groups.ts'
import { COORDINATOR, isSameRole, SHARED_LIAISON } from '../shared/roles.ts'
import type { MeetingPlace, NewRole, Obstacle, Person, Place, RoleFile, RunningAgent } from '../shared/types.ts'
import { loadMeetingPlace, loadNewRoles, meetCandidate, Refusal } from './api.ts'
import type { Where } from './api.ts'
import { SessionChoice, toolObstacle, toolOptions, usualTool } from './CandidateTool.tsx'
import { GuestChoice } from './GuestChoice.tsx'
import { FolderChoice } from './FolderChoice.tsx'
import { Dropdown } from './Dropdown.tsx'
import { AboutRole, PersonWindow, RoleText, Portrait, roleOption } from './PersonWindow.tsx'
import { ObstacleBox } from './Obstacle.tsx'
import { keepOwn, NameField } from './NameField.tsx'
import type { TypedName } from './NameField.tsx'
import { PhotoChoice } from './PhotoChoice.tsx'

/** Most often someone is needed who finds something out. */
const FIRST_CHOICE = 'researcher'
const OTHER_FOLDER = '/'
const refusalOf = (e: unknown): Obstacle => (e instanceof Refusal && e.obstacle ? e.obstacle : { reason: e instanceof Error ? e.message : String(e), ways: [] })

interface Props { projects: string[]; /** What is there on this computer. */ places?: Place[] | undefined; /** Open sessions of nobody. */ running?: RunningAgent[]; /** Also former ones. */ people: Person[]; usedPhotos: string[]; seed?: string; /** Someone who can't come back. Role and project are theirs. */ succeeds?: Person | undefined; /** Connected projects that need a shared liaison. The role is given then. */ group?: GroupState | undefined; onClose: () => void; onMet: (person: Person) => Promise<void> }

/** Starts someone the user wants to get to know. */
export function CandidateDialog({ projects: listed, places, running = [], people, usedPhotos, seed = '', succeeds, group, onClose, onMet }: Props) {
  // The same start keeps its ID, so that trying again can't start two agents.
  const [id] = useState(() => crypto.randomUUID())
  const [project, setProject] = useState((succeeds?.covers ? listed[0] : succeeds?.repo) ?? group?.projects[0] ?? listed[0] ?? '')
  /** Folders EverTower doesn't know as projects yet. */
  const [added, setAdded] = useState<{ project: string; path: string }[]>([])
  const [isChoosing, setChoosing] = useState(false)
  const [chosenTool, setTool] = useState<Tool | null>(succeeds ? succeeds.tool ?? 'claude' : null)
  const [chosenSession, setSession] = useState<string | null>(null)
  const [place, setPlace] = useState<{ key: string; place: MeetingPlace } | null>(null)
  const [seen, setSeen] = useState<Record<string, RoleFile>>({})
  const [covers, setCovers] = useState<string[]>([])
  const [guests, setGuests] = useState<string[]>([])
  const [saidIsMan, setSaidIsMan] = useState<boolean | null>(null)
  const [known, setKnown] = useState<{ key: string; place: string; roles: NewRole[] } | null>(null)
  const [chosenRole, setRole] = useState<string | null>(null)
  const [chosenPhoto, setPhoto] = useState<string | null>(null)
  const [typedName, setTypedName] = useState<TypedName | null>(null)
  const [error, setError] = useState<Obstacle | null>(null)
  const [isStarting, setStarting] = useState(false)

  const projects = [...listed, ...added.map((a) => a.project).filter((p) => !listed.includes(p))]
  const folder = listed.includes(project) ? undefined : added.find((a) => a.project === project)?.path
  // A shared liaison writes to other agents, which only Claude Code can.
  const tool: Tool = group ? 'claude' : chosenTool ?? usualTool(places)
  const noTool = toolObstacle(tool, places)
  const terminal = tool === 'claude' || noTool ? null : tool
  const inPi = terminal === 'pi'
  // Which roles are possible is known before the session is there, except for what pi itself lacks.
  const placeKey = JSON.stringify([project, folder, isSameRole(succeeds?.role ?? chosenRole ?? '', COORDINATOR)])
  const meetingPlace = place?.key === placeKey ? place.place : null
  // In Copilot only those that really can't do more than read.
  const sessions = terminal && meetingPlace ? running.filter((r) => r.tool === terminal && r.path === meetingPlace.path && (inPi || r.onlyReads)) : []
  const session = sessions.find((s) => s.sessionId === chosenSession) ?? (sessions.length === 1 ? sessions[0] : undefined)
  const sessionId = session?.sessionId
  // Copilot learns the folders of a coordinator from its command.
  const coversKey = JSON.stringify(terminal === 'copilot' ? covers : [])
  const placeOfRoles = JSON.stringify([project, folder, terminal])
  const rolesKey = JSON.stringify([placeOfRoles, coversKey, sessionId])

  const [changes, setChanges] = useState(0)
  useEffect(() => {
    if (!project) return
    let isGone = false
    const where: Where = { project, folder }
    loadNewRoles(where, terminal ? { tool: terminal, session: sessionId, covers: JSON.parse(coversKey) as string[] } : undefined)
      .then((roles) => { if (!isGone) setKnown({ key: rolesKey, place: placeOfRoles, roles }) })
      .catch((e: unknown) => { if (!isGone) setError(refusalOf(e)) })
    return () => { isGone = true }
  }, [project, folder, terminal, sessionId, coversKey, placeOfRoles, rolesKey, changes])
  useEffect(() => {
    if (!terminal || !project) return
    let isGone = false
    const [, , coordinates] = JSON.parse(placeKey) as [string, string | undefined, boolean]
    loadMeetingPlace(coordinates ? { coordinator: 'yes' } : { project, folder })
      .then((found) => { if (!isGone) setPlace({ key: placeKey, place: found }) })
      .catch((e: unknown) => { if (!isGone) setError(refusalOf(e)) })
    return () => { isGone = true }
  }, [terminal, project, folder, placeKey])

  // A shared liaison is added in its group.
  // The ones from before the session appeared stay until the new ones are there.
  const isCurrent = known?.key === rolesKey
  const roles = (isCurrent || (terminal && known?.place === placeOfRoles) ? known!.roles : []).filter((r) => succeeds || group || !isSameRole(r.name, SHARED_LIAISON))
  const role = group ? roles.find((r) => isSameRole(r.name, SHARED_LIAISON)) : succeeds ? roles.find((r) => isSameRole(r.name, succeeds.role)) : roles.find((r) => r.name === chosenRole) ?? roles.find((r) => r.name === FIRST_CHOICE && !r.obstacle) ?? roles.find((r) => !r.obstacle)
  const isMan = succeeds ? isManIn(succeeds.photo) ?? saidIsMan : null
  const free = portraitsFor(role?.name ?? '', people, usedPhotos, isMan, seed)
  const photo = free.length === 0 || (chosenPhoto !== null && isUploaded(chosenPhoto)) || free.some((p) => p.photo === chosenPhoto) ? chosenPhoto : free[0]!.photo
  const portrait = free.find((p) => p.photo === photo)
  const name = typedName?.text ?? (portrait && role ? suggestName(portrait, role.name, group?.name ?? project) : '')
  const isCoordinator = isSameRole(role?.name ?? '', COORDINATOR)
  // Employing uses the version that was shown, so a changed one never takes its place by itself.
  const current = role?.file
  if (inPi && current && !seen[role.name]) setSeen({ ...seen, [role.name]: current })
  const file = role && current ? seen[role.name] ?? current : undefined
  const isChanged = file?.print !== current?.print
  const command = !meetingPlace || (isCoordinator && !succeeds && covers.length === 0) ? undefined : inPi ? meetingPlace.command : role?.command
  const isReady = !noTool && isCurrent && !isChanged && !isChoosing && (!terminal || session !== undefined) && (!isCoordinator || succeeds !== undefined || covers.length > 0) && role !== undefined && !role.obstacle && name.trim() !== '' && photo !== null && (!succeeds || isMan !== null) && !isStarting

  const start = async (e: FormEvent) => {
    e.preventDefault()
    if (!isReady) return
    setStarting(true)
    setError(null)
    try {
      const person = await meetCandidate({ id, project, ...(folder && { folder }), ...(terminal && { tool: terminal, sessionId: sessionId!, ...(file && { print: file.print }) }), role: role.name, name: name.trim(), photo, ...(guests.length > 0 && { guests }), ...(isCoordinator && !succeeds && { covers }), ...(group && { group: group.id }), ...(succeeds && { succeeds: succeeds.id, ...(saidIsMan !== null && { isMan: saidIsMan }) }) })
      onClose()
      await onMet(person)
    } catch (e) {
      setError(refusalOf(e))
      setStarting(false)
      // The file of the role may have changed.
      setChanges(changes + 1)
    }
  }
  const chooseProject = (next: string) => { setError(null); if (next === OTHER_FOLDER) setChoosing(true); else { setChoosing(false); setProject(next) } }
  const useFolder = async (dir: string) => {
    setError(null)
    try {
      const found = await loadMeetingPlace({ folder: dir })
      setAdded([...added.filter((a) => a.project !== found.project), { project: found.project, path: found.path }])
      setProject(found.project)
      setChoosing(false)
    } catch (e) {
      setError(refusalOf(e))
    }
  }
  const toolField = !group && (
    <>
      <label htmlFor="candidate-tool">Works in</label>
      <Dropdown id="candidate-tool" value={tool} options={toolOptions(places)} onChange={(next) => { setTool(next as Tool); setError(null) }} />
      {noTool && <ObstacleBox obstacle={noTool} />}
      {tool === 'claude' && !noTool && <p className="hint">EverTower starts it in the background. It stays there when you stop EverTower, and its profile says how to end it.</p>}
    </>
  )
  const title = succeeds ? `Successor of ${succeeds.name}` : group ? `Shared liaison for ${group.name}` : 'New candidate'
  const roleName = role?.name ?? ''
  const card = role && !role.obstacle && !noTool && (
    <>
      <Portrait photo={photo} isOwn={photo !== null && isUploaded(photo)} name={name} project={group?.name ?? project} role={roleName} />
      <NameField id="candidate-name" value={name} onChange={setTypedName} isMan={portrait?.isMan ?? isMan} role={roleName} {...{ photo, people, seed }} project={group?.name ?? project} />
      <PhotoChoice photos={free.map((p) => ({ photo: p.photo, label: p.firstName }))} needsNew={free.length === 0} chosen={photo} onChoose={(next) => { setPhoto(next); setTypedName(keepOwn) }} />
    </>
  )
  return (
    <PersonWindow
      title={title} role={roleName} onClose={onClose} onSubmit={(e) => void start(e)} card={card}
      intro={<p>You talk first, and employ them once you agree on the assignment. Until then they can only read the project{group && 's'}.</p>}
      buttons={<>
        <button type="button" onClick={onClose}>Cancel</button>
        <button type="submit" className="primary" disabled={!isReady}>{isStarting ? 'Starting…' : 'Start the conversation'}</button>
      </>}
    >
      {succeeds && <p className="hint">The project, the role, the character and the assignment come along. Earlier messages stay {succeeds.name}’s, and the new person hasn’t read them. They take over once you employ them.</p>}
      {succeeds && isManIn(succeeds.photo) === null && (
        <fieldset className="gender">
          <legend>{succeeds.name} is</legend>
          <label><input type="radio" name="gender" checked={saidIsMan === false} onChange={() => setSaidIsMan(false)} /> a woman</label>
          <label><input type="radio" name="gender" checked={saidIsMan === true} onChange={() => setSaidIsMan(true)} /> a man</label>
        </fieldset>
      )}
      {group && <p className="hint">Reads {group.projects.join(', ')}, and can’t change anything there.</p>}
      {!succeeds && !group && <>
        {isCoordinator ? (
          <fieldset className="covers">
            <legend>Projects to talk about</legend>
            {listed.length === 0 && <p className="hint">EverTower knows no project yet. Meet or add an agent in a project first.</p>}
            {listed.map((p) => <label key={p}><input type="checkbox" checked={covers.includes(p)} onChange={() => setCovers(covers.includes(p) ? covers.filter((c) => c !== p) : [...covers, p])} /> {p}</label>)}
          </fieldset>
        ) : <>
          <label htmlFor="candidate-project">Project</label>
          <Dropdown id="candidate-project" value={isChoosing ? OTHER_FOLDER : project} options={[...projects.map((p) => ({ value: p, label: p, note: added.find((a) => a.project === p)?.path })), { value: OTHER_FOLDER, label: 'Another folder…' }]} onChange={chooseProject} />
          {isChoosing && <FolderChoice tool="project" from="~" busy={false} onChoose={(dir) => void useFolder(dir)} onCancel={() => setChoosing(false)} />}
        </>}
        <label htmlFor="candidate-role">Role</label>
        <Dropdown id="candidate-role" value={roleName} options={roles.map((r) => roleOption(r.name, r.obstacle))} onChange={(next) => { setRole(next); setTypedName(keepOwn) }} />
      </>}
      {role && <AboutRole role={role.name}>{role.description}</AboutRole>}
      {!noTool && role?.obstacle && <ObstacleBox obstacle={role.obstacle} />}
      {toolField}
      {terminal && isCoordinator && !succeeds && covers.length === 0 && <p className="hint">Choose the projects first. The command for the terminal then appears here.</p>}
      {terminal && command && !isChoosing && <SessionChoice tool={terminal} command={command} sessions={sessions} chosen={sessionId} onChoose={setSession} />}
      {inPi && file && !role?.obstacle && <RoleText file={file} once />}
      {inPi && isChanged && current && <p className="error" role="status">The role file has changed while this window was open. <button type="button" className="quiet" onClick={() => setSeen({ ...seen, [role.name]: current })}>Show the new version</button></p>}
      <GuestChoice chosen={guests} onChange={setGuests} />
      {error && <div role="alert"><ObstacleBox obstacle={error} /></div>}
    </PersonWindow>
  )
}
