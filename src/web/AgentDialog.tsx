import { useState } from 'react'
import type { FormEvent } from 'react'
import { portraitsFor, suggestName } from '../shared/portraits.ts'
import type { Obstacle, Person, RoleFile, RunningAgent, SessionChoices } from '../shared/types.ts'
import { addPerson, continueAs } from './api.ts'
import { StatusTag } from './Consoles.tsx'
import { Modal } from './Modal.tsx'
import { ObstacleBox } from './Obstacle.tsx'
import { toolsText } from './RoleChange.tsx'
import { useChoices } from './useChoices.ts'

const SOMEONE_NEW = ''
const FIRST_CHOICE = 'worker'

interface Props { agent: RunningAgent; people: Person[]; onClose: () => void; onAdded: () => Promise<void> }

/** The role the agent already has, unless the user wants another one. */
function suggestRole({ roles }: SessionChoices): string {
  const possible = roles.filter((r) => !r.obstacle)
  return (possible.find((r) => r.name === FIRST_CHOICE) ?? possible[0] ?? roles.find((r) => r.name !== FIRST_CHOICE) ?? roles[0])?.name ?? ''
}

function Facts({ agent, isClosed }: { agent: RunningAgent; isClosed: boolean }) {
  return (
    <dl className="facts">
      <dt>Session</dt><dd>{agent.name}</dd>
      <dt>Folder</dt><dd><code>{agent.path}</code></dd>
      <dt>Works in</dt><dd>{agent.tool === 'pi' ? 'pi' : 'Claude Code'}</dd>
      <dt>Status</dt><dd><StatusTag status={isClosed ? 'offline' : agent.status} /></dd>
    </dl>
  )
}

/** What is known about an open session, and who it could be. Only what really works can be chosen and added. */
export function AgentDialog({ agent: first, people, onClose, onAdded }: Props) {
  const { choices, isClosed, error: loadError } = useChoices(first.sessionId)
  const [who, setWho] = useState(SOMEONE_NEW)
  const [chosenRole, setChosenRole] = useState<string | null>(null)
  const [photo, setPhoto] = useState<string | null>(null)
  const [typedName, setTypedName] = useState<string | null>(null)
  const [seen, setSeen] = useState<Record<string, RoleFile>>({})
  const [error, setError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)

  const agent = choices?.agent ?? first
  const role = chosenRole ?? (choices ? suggestRole(choices) : FIRST_CHOICE)
  const portraits = portraitsFor(role, people)
  const portrait = portraits.find((p) => p.photo === photo) ?? portraits[0]!
  const name = typedName ?? suggestName(portrait, role, agent.project)
  const returning = choices?.returning.find((p) => p.id === who)
  const chosen = choices?.roles.find((r) => r.name === role)
  // In pi, adding someone approves the version that is shown, so a changed one never takes its place by itself.
  const current = chosen?.file
  if (agent.tool === 'pi' && current && !seen[role]) setSeen({ ...seen, [role]: current })
  const file = agent.tool === 'pi' ? seen[role] ?? current : current
  const isChanged = !returning && current !== undefined && file?.print !== current.print
  const obstacle: Obstacle | null | undefined = returning ? returning.obstacle : chosen?.obstacle
  const isReady = choices !== null && !isClosed && !isChanged && obstacle === null && (returning !== undefined || name.trim() !== '')

  const add = async (e: FormEvent) => {
    e.preventDefault()
    if (!isReady) return
    setAdding(true)
    setError(null)
    try {
      await (returning ? continueAs(returning.id, agent.sessionId) : addPerson({ sessionId: agent.sessionId, name, role, photo: portrait.photo, ...(file && { print: file.print }) }))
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
        <Facts agent={agent} isClosed={isClosed} />
        {choices?.owner && <p className="role hint">EverTower counts this session as {choices.owner}’s.</p>}
        {choices && choices.returning.length > 0 && (
          <>
            <label htmlFor="agent-who">Who is it?</label>
            <select id="agent-who" value={who} onChange={(e) => setWho(e.target.value)}>
              <option value={SOMEONE_NEW}>Someone new</option>
              {choices.returning.map((p) => <option key={p.id} value={p.id}>{p.name}{agent.tool === 'pi' && ', starting fresh'}</option>)}
            </select>
          </>
        )}
        {returning
          ? <p className="role hint">{agent.tool === 'pi'
            ? `${returning.name} won’t remember earlier work in this session. To go on with it, close this session and use the command in the profile of ${returning.name}.`
            : `From now on ${returning.name} is a ${returning.role}, as this session was started. Other sessions with another role no longer count as theirs.`}</p>
          : (
            <>
              <label htmlFor="agent-role">Role</label>
              <select id="agent-role" value={role} disabled={!choices} onChange={(e) => setChosenRole(e.target.value)}>
                {choices ? choices.roles.map((r) => <option key={r.name} value={r.name}>{r.name}{r.obstacle && ' (not possible yet)'}</option>) : <option value={role}>{role}</option>}
              </select>
              <p className="role hint">{chosen?.description}{role === FIRST_CHOICE && ' A standard agent that follows the rules of its project.'}</p>
            </>
          )}
        {!returning && file && current && (
          <>
            <p className="role hint">May use: {toolsText(file.tools)}<br />Instructions: <code>{file.path}</code></p>
            <pre className="instructions" tabIndex={0} aria-label="Instructions">{file.instructions}</pre>
          </>
        )}
        {isChanged && <p className="error" role="status">The role file has changed while this window was open. <button type="button" className="quiet" onClick={() => setSeen({ ...seen, [role]: current })}>Show the new version</button></p>}
        {obstacle && <ObstacleBox obstacle={obstacle} />}
        {!returning && !obstacle && (
          <>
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
          </>
        )}
        {isClosed && !error && <p className="error" role="alert">This session is closed.{obstacle ? ' This window continues when it is open again.' : ' Open it again to add it.'}</p>}
        {!isClosed && !obstacle && <p className="role hint">{choices ? 'EverTower reads its messages only after you add it.' : 'Checking what this session can do…'}</p>}
        {(error ?? loadError) && <p className="error" role="alert">{error ?? loadError}</p>}
        <div className="actions">
          <button type="button" onClick={onClose}>Not now</button>
          <button type="submit" className="primary" disabled={adding || !isReady}>{adding ? 'Adding…' : returning ? `Continue as ${returning.name}` : 'Add to EverTower'}</button>
        </div>
      </form>
    </Modal>
  )
}
