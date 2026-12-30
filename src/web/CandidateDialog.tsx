import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { isManIn, isUploaded, portraitsFor, suggestName } from '../shared/portraits.ts'
import { isAuditor, isSameRole } from '../shared/roles.ts'
import type { PortraitState, NewRole, Obstacle, Person } from '../shared/types.ts'
import { loadNewRoles, meetCandidate, Refusal } from './api.ts'
import { AboutRole, PersonWindow, Portrait } from './PersonWindow.tsx'
import { ObstacleBox } from './Obstacle.tsx'
import { keepOwn, NameField } from './NameField.tsx'
import type { TypedName } from './NameField.tsx'
import { PhotoChoice } from './PhotoChoice.tsx'
import { useCreated } from './useCreated.ts'

/** Most often someone is needed who finds something out. */
const FIRST_CHOICE = 'researcher'

interface Props { projects: string[]; /** Also former ones. */ people: Person[]; usedPhotos: string[]; seed?: string; portraits?: PortraitState | undefined; /** Someone who can't come back. Role and project are theirs. */ succeeds?: Person | undefined; onClose: () => void; onMet: (person: Person) => Promise<void> }

/** Starts someone the user wants to get to know. */
export function CandidateDialog({ projects, people, usedPhotos, seed = '', portraits, succeeds, onClose, onMet }: Props) {
  // The same start keeps its ID, so that trying again can't start two agents.
  const [id] = useState(() => crypto.randomUUID())
  const [project, setProject] = useState(succeeds?.repo ?? projects[0] ?? '')
  const [saidIsMan, setSaidIsMan] = useState<boolean | null>(null)
  const [known, setKnown] = useState<{ project: string; roles: NewRole[] } | null>(null)
  const created = useCreated(portraits)
  const [chosenRole, setRole] = useState<string | null>(null)
  const [chosenPhoto, setPhoto] = useState<string | null>(null)
  const [typedName, setTypedName] = useState<TypedName | null>(null)
  const [error, setError] = useState<Obstacle | null>(null)
  const [isStarting, setStarting] = useState(false)

  useEffect(() => {
    let isGone = false
    loadNewRoles(project)
      .then((roles) => { if (!isGone) setKnown({ project, roles }) })
      .catch((e: Error) => { if (!isGone) setError({ reason: e.message, ways: [] }) })
    return () => { isGone = true }
  }, [project])

  const roles = known?.project === project ? known.roles : []
  const role = succeeds ? roles.find((r) => isSameRole(r.name, succeeds.role)) : roles.find((r) => r.name === chosenRole) ?? roles.find((r) => r.name === FIRST_CHOICE && !r.obstacle) ?? roles.find((r) => !r.obstacle)
  const isMan = succeeds ? isManIn(succeeds.photo) ?? saidIsMan : null
  const free = portraitsFor(role?.name ?? '', people, usedPhotos, isMan, seed, created.photos)
  const photo = free.length === 0 || (chosenPhoto !== null && isUploaded(chosenPhoto)) || free.some((p) => p.photo === chosenPhoto) ? chosenPhoto : free[0]!.photo
  const portrait = free.find((p) => p.photo === photo)
  const name = typedName?.text ?? (portrait && role ? suggestName(portrait, role.name, project) : '')
  const isReady = role !== undefined && !role.obstacle && name.trim() !== '' && photo !== null && (!succeeds || isMan !== null) && !isStarting

  const start = async (e: FormEvent) => {
    e.preventDefault()
    if (!isReady) return
    setStarting(true)
    setError(null)
    try {
      const person = await meetCandidate({ id, project, role: role.name, name: name.trim(), photo, ...(succeeds && { succeeds: succeeds.id, ...(saidIsMan !== null && { isMan: saidIsMan }) }) })
      onClose()
      await onMet(person)
    } catch (e) {
      setError(e instanceof Refusal && e.obstacle ? e.obstacle : { reason: e instanceof Error ? e.message : String(e), ways: [] })
      setStarting(false)
    }
  }
  const title = succeeds ? `Successor of ${succeeds.name}` : 'New candidate'
  const roleName = role?.name ?? ''
  const card = !role?.obstacle && (
    <>
      <Portrait photo={photo} isOwn={photo !== null && isUploaded(photo)} {...{ name, project }} role={roleName} />
      <NameField id="candidate-name" value={name} onChange={setTypedName} isMan={portrait?.isMan ?? isMan} role={roleName} {...{ photo, project, people, seed }} />
      <PhotoChoice created={{ ...created, create: () => { setPhoto(photo); created.create() } }} photos={free.map((p) => ({ photo: p.photo, label: p.firstName }))} needsNew={free.length === 0} chosen={photo} onChoose={(next) => { setPhoto(next); setTypedName(keepOwn) }} />
    </>
  )
  return (
    <PersonWindow
      title={title} role={roleName} onClose={onClose} onSubmit={(e) => void start(e)} card={card}
      intro={<p>You talk first, and employ them once you agree on the assignment. Until then they can only read the project.</p>}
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
      {!succeeds && <>
        <label htmlFor="candidate-project">Project</label>
        <select id="candidate-project" value={project} onChange={(e) => { setProject(e.target.value); setError(null) }}>
          {projects.map((p) => <option key={p}>{p}</option>)}
        </select>
        <label htmlFor="candidate-role">Role</label>
        <select id="candidate-role" value={roleName} onChange={(e) => { setRole(e.target.value); setTypedName(keepOwn) }}>
          {roles.map((r) => <option key={r.name} value={r.name}>{r.name}{r.obstacle && ' (not possible yet)'}</option>)}
        </select>
      </>}
      {role && <AboutRole role={role.name}>{role.description}{isAuditor(role.name) && ' Works from EverTower’s own folder, where the instructions are, and can read the project from there.'}</AboutRole>}
      {role?.obstacle && <ObstacleBox obstacle={role.obstacle} />}
      {error && <div role="alert"><ObstacleBox obstacle={error} /></div>}
    </PersonWindow>
  )
}
