import { useState } from 'react'
import type { FormEvent } from 'react'
import { fitsRole, isManIn, isUploaded, portraitsFor, suggestName } from '../shared/portraits.ts'
import { TOOL_NAMES } from '../shared/tools.ts'
import type { Tool } from '../shared/tools.ts'
import type { Assignment, Lost, Obstacle, Person, Returning, RoleFile, RunningAgent, SessionChoices } from '../shared/types.ts'
import { addPerson, continueAs } from './api.ts'
import { AssignmentFields } from './Assignment.tsx'
import { StatusTag } from './Consoles.tsx'
import { Dropdown } from './Dropdown.tsx'
import { AboutRole, PersonWindow, Portrait, roleOption } from './PersonWindow.tsx'
import { ObstacleBox } from './Obstacle.tsx'
import { keepOwn, NameField } from './NameField.tsx'
import type { TypedName } from './NameField.tsx'
import { PhotoChoice } from './PhotoChoice.tsx'
import { toolsText } from './RoleChange.tsx'
import { useChoices } from './useChoices.ts'

const SOMEONE_NEW = ''
const FIRST_CHOICE = 'worker'

interface Props { agent: RunningAgent; /** Also former ones. */ people: Person[]; usedPhotos: string[]; seed?: string; onClose: () => void; onAdded: () => Promise<void> }

/** The role the agent already has, unless the user wants another one. */
function suggestRole({ roles }: SessionChoices): string {
  const possible = roles.filter((r) => !r.obstacle)
  return (possible.find((r) => r.name === FIRST_CHOICE) ?? possible[0] ?? roles.find((r) => r.name !== FIRST_CHOICE) ?? roles[0])?.name ?? ''
}

function Facts({ agent, isClosed }: { agent: RunningAgent; isClosed: boolean }) {
  return (
    <dl className="session-facts">
      <div><dt>Session</dt><dd>{agent.name}</dd></div>
      <div><dt>Status</dt><dd><StatusTag status={isClosed ? 'offline' : agent.status} /></dd></div>
      <div><dt>Works in</dt><dd>{TOOL_NAMES[agent.tool ?? 'claude']}</dd></div>
      <div><dt>Folder</dt><dd><code>{agent.path}</code></dd></div>
    </dl>
  )
}

/** What it means that someone goes on in this session. */
function Returns({ person: { name, role, movesFrom }, tool }: { person: Returning; tool: Tool }) {
  if (movesFrom) {
    return (
      <dl className="facts moves">
        <dt>Comes along</dt><dd>Name, photo, character, the role {role}, and all messages and conversations.</dd>
        <dt>Stays behind</dt><dd>What {name} remembers from {TOOL_NAMES[movesFrom]}. A short handover note in the project helps: ask for it there first, and have it read here.</dd>
      </dl>
    )
  }
  return (
    <p className="hint">{tool !== 'claude'
      ? `${name} won’t remember earlier work in this session. To go on with it, close this session and use the command in the profile of ${name}.`
      : `From now on ${name} is a ${role}, as this session was started. Other sessions with another role no longer count as theirs.`}</p>
  )
}

/** What a new person gets from the one who can't come back. */
const TakesOver = ({ from: { name, role } }: { from: Lost }) => (
  <dl className="facts moves">
    <dt>Comes along</dt><dd>The role {role}, the assignment, the project, the character, and a place in the conversations from now on.</dd>
    <dt>Stays behind</dt><dd>Earlier messages stay {name}’s. The new person hasn’t read them, and is marked as Reincarnated.</dd>
  </dl>
)

/** What is known about an open session, and who it could be. Only what really works can be chosen and added. */
export function AgentDialog({ agent: first, people, usedPhotos, seed = '', onClose, onAdded }: Props) {
  const { choices, isClosed, error: loadError } = useChoices(first.sessionId)
  const [chosenWho, setWho] = useState<string | null>(null)
  const [saidIsMan, setSaidIsMan] = useState<boolean | null>(null)
  const [chosenRole, setChosenRole] = useState<string | null>(null)
  const [photo, setPhoto] = useState<string | null>(null)
  const [typedName, setTypedName] = useState<TypedName | null>(null)
  const [seen, setSeen] = useState<Record<string, RoleFile>>({})
  const [typedAssignment, setAssignment] = useState<Assignment | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)

  const agent = choices?.agent ?? first
  // With only one person missing here, it is most likely their work.
  const possible = choices?.successors.filter((p) => !p.obstacle) ?? []
  const who = chosenWho ?? (possible.length === 1 ? possible[0]!.id : SOMEONE_NEW)
  const returning = choices?.returning.find((p) => p.id === who)
  const lost = choices?.successors.find((p) => p.id === who)
  const role = lost?.role ?? chosenRole ?? (choices ? suggestRole(choices) : FIRST_CHOICE)
  const isMan = lost ? lost.isMan ?? saidIsMan : null
  const knowsGender = !lost || isMan !== null
  const free = portraitsFor(role, people, usedPhotos, isMan, seed)
  // Whoever was removed can come back, with the same photo.
  const before = !lost && choices?.before && (isManIn(choices.before.photo) !== false || fitsRole({ isMan: false }, role)) ? choices.before : undefined
  const photos = [...(before ? [{ photo: before.photo, label: before.name }] : []), ...free.map((p) => ({ photo: p.photo, label: p.firstName }))]
  const isUpload = photo !== null && isUploaded(photo)
  const chosenPhoto = isUpload || photos.some((p) => p.photo === photo) ? photo : before?.isTheirs ? before.photo : free[0]?.photo ?? null
  const comesBack = before && (before.isTheirs || chosenPhoto === before.photo) ? before : undefined
  const { topic, text } = typedAssignment ?? comesBack?.assignment ?? { topic: '', text: '' }
  // Whoever comes back would silently keep an assignment that was emptied here.
  const assignment = topic.trim() || text.trim() || comesBack?.assignment ? { topic, text } : undefined
  const portrait = free.find((p) => p.photo === chosenPhoto)
  const name = typedName?.text ?? (portrait ? suggestName(portrait, role, agent.project) : before?.photo === chosenPhoto ? before?.name ?? '' : '')
  const chosen = choices?.roles.find((r) => r.name === role)
  // In pi, adding someone approves the version that is shown, so a changed one never takes its place by itself.
  const current = returning ? returning.file : lost ? lost.file : chosen?.file
  const key = returning ?? lost ? `person ${who}` : `role ${role}`
  if (agent.tool === 'pi' && current && !seen[key]) setSeen({ ...seen, [key]: current })
  const file = agent.tool === 'pi' ? seen[key] ?? current : current
  const isChanged = current !== undefined && file?.print !== current.print
  const obstacle: Obstacle | null | undefined = returning ? returning.obstacle : lost ? lost.obstacle : chosen?.obstacle
  const isReady = choices !== null && !isClosed && !isChanged && obstacle === null && (returning !== undefined || (name.trim() !== '' && chosenPhoto !== null && knowsGender))

  const choosePhoto = (next: string) => { setPhoto(next); setTypedName(keepOwn) }
  const add = async (e: FormEvent) => {
    e.preventDefault()
    if (!isReady) return
    setAdding(true)
    setError(null)
    try {
      await (returning ? continueAs(returning.id, agent.sessionId, current && file?.print) : addPerson({ sessionId: agent.sessionId, name, photo: chosenPhoto!, ...(lost ? { succeeds: lost.id, ...(isMan !== null && { isMan }) } : { role, ...(assignment && { assignment }) }), ...(file && { print: file.print }) }))
      onClose()
      await onAdded()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setAdding(false)
    }
  }
  // Whoever goes on here is known already, so there is nothing to choose.
  const card = returning
    ? <Portrait photo={people.find((p) => p.id === returning.id)?.photo ?? null} name={returning.name} role={returning.role} project={agent.project} />
    : !obstacle && (
      <>
        <Portrait photo={knowsGender ? chosenPhoto : null} isOwn={isUpload} {...{ name, role }} project={agent.project} />
        <NameField id="agent-name" value={name} onChange={setTypedName} photo={chosenPhoto} isMan={portrait?.isMan ?? isMan} {...{ role, people, seed }} project={agent.project} />
        {choices && knowsGender && <PhotoChoice photos={photos} needsNew={free.length === 0} chosen={chosenPhoto} onChoose={choosePhoto} />}
        {before && <p className="hint">{before.photo === chosenPhoto ? `${before.name} comes back, with all earlier messages.` : before.isTheirs ? `This was ${before.name}’s session, so the earlier messages come back too.` : `The first photo is ${before.name}’s, who was removed. Choose it only if this is ${before.name} again.`}</p>}
      </>
    )
  const photoOf = (id: string) => <img src={people.find((p) => p.id === id)?.photo} alt="" width={28} height={28} />
  const noteOf = (...notes: (string | false | undefined | null)[]) => notes.filter(Boolean).join(', ') || undefined
  const whoOptions = [
    { value: SOMEONE_NEW, label: 'Someone new', icon: <span className="option-icon">+</span> },
    ...(choices?.returning ?? []).map((p) => ({ value: p.id, label: p.name, icon: photoOf(p.id), note: noteOf(p.movesFrom ? `until now in ${TOOL_NAMES[p.movesFrom]}` : agent.tool && 'starting fresh', p.obstacle && 'not possible yet') })),
    ...(choices?.successors ?? []).map((p) => ({ value: p.id, label: `Successor of ${p.name}`, icon: photoOf(p.id), note: noteOf(p.obstacle && 'not possible yet') })),
  ]
  return (
    <PersonWindow
      title="Agent details" intro={<Facts agent={agent} isClosed={isClosed} />} role={returning?.role ?? role} onClose={onClose} onSubmit={(e) => void add(e)} card={card}
      buttons={<>
        {(error ?? loadError) && <p className="error" role="alert">{error ?? loadError}</p>}
        {isClosed && !error && <p className="error" role="alert">This session is closed.{obstacle ? ' This window continues when it is open again.' : ' Open it again to add it.'}</p>}
        {!isClosed && !obstacle && !error && !loadError && <p className="hint">{choices ? !choices.owner && 'EverTower reads its messages only after you add it.' : 'Checking what this session can do…'}</p>}
        <button type="button" onClick={onClose}>Not now</button>
        <button type="submit" className="primary" disabled={adding || !isReady}>{adding ? 'Adding…' : returning ? `Continue as ${returning.name}` : lost ? `Take over from ${lost.name}` : 'Add to EverTower'}</button>
      </>}
    >
      {choices?.owner && <p className="hint">EverTower counts this session as {choices.owner}’s.</p>}
      {choices?.owner && !obstacle && <p className="hint">If it is someone new, add them here. {choices.owner} keeps the other sessions.</p>}
      {choices && choices.returning.length + choices.successors.length > 0 && (
        <>
          <label htmlFor="agent-who">Who is it?</label>
          <Dropdown id="agent-who" value={who} options={whoOptions} onChange={(next) => { setWho(next); setPhoto(null); setTypedName(null); setSaidIsMan(null) }} />
        </>
      )}
      {returning
        ? <Returns person={returning} tool={agent.tool ?? 'claude'} />
        : lost ? <TakesOver from={lost} /> : (
          <>
            <label htmlFor="agent-role">Role</label>
            <Dropdown id="agent-role" value={role} disabled={!choices} options={choices ? choices.roles.map((r) => roleOption(r.name, r.obstacle)) : [roleOption(role)]} onChange={(next) => { setChosenRole(next); setTypedName(keepOwn) }} />
            <AboutRole role={role}>{chosen?.description}{role === FIRST_CHOICE && ' A standard agent that follows the rules of its project.'}</AboutRole>
          </>
        )}
      {!obstacle && lost && lost.isMan === null && (
        <fieldset className="gender">
          <legend>{lost.name} is</legend>
          {[{ label: 'a man', value: true }, { label: 'a woman', value: false }].map(({ label, value }) => (
            <label key={label}><input type="radio" name="gender" checked={saidIsMan === value} onChange={() => { setSaidIsMan(value); setPhoto(null) }} /> {label}</label>
          ))}
        </fieldset>
      )}
      {file && current && (
        <>
          <p className="hint">May use: {toolsText(file.tools)}<br />Instructions: <code>{file.path}</code></p>
          <pre className="instructions" tabIndex={0} aria-label="Instructions">{file.instructions}</pre>
        </>
      )}
      {isChanged && <p className="error" role="status">The role file has changed while this window was open. <button type="button" className="quiet" onClick={() => setSeen({ ...seen, [key]: current })}>Show the new version</button></p>}
      {obstacle && <ObstacleBox obstacle={obstacle} />}
      {!returning && !obstacle && !lost && <AssignmentFields value={{ topic, text }} isOptional onChange={setAssignment} />}
    </PersonWindow>
  )
}
