import { useState } from 'react'
import { jobOf } from '../shared/profile.ts'
import { gapsOf, newsText, toldOf } from '../shared/replacement.ts'
import type { Person, PersonState, ReplacementState } from '../shared/types.ts'
import { send } from './api.ts'
import { Dropdown } from './Dropdown.tsx'
import { Modal } from './Modal.tsx'
import { Face } from './people.tsx'

const list = new Intl.ListFormat('en')
const listNames = (all: Pick<Person, 'name'>[]) => list.format(all.map((p) => p.name))

interface Props { /** Ticked at first. */ person: Person; /** Everyone in the team. */ people: Person[]; states: PersonState[]; onClose: () => void; onSaved: () => Promise<void> }

/** The user's confirmation: who leaves, who takes over, who hears of it, and in which words. */
export function ReplaceDialog({ person, people, states, onClose, onSaved }: Props) {
  const [leavingIds, setLeavingIds] = useState<string[]>([person.id])
  const [successorId, setSuccessorId] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const successor = people.find((p) => p.id === successorId)
  const leaving = people.filter((p) => leavingIds.includes(p.id))
  const toggle = (id: string) => {
    setLeavingIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]))
    if (id === successorId) setSuccessorId('')
  }
  const told = toldOf(leavingIds, successorId, people)
  const silent = leaving.filter((p) => (states.find((s) => s.personId === p.id)?.sessions.length ?? 0) === 0)
  const confirm = async () => {
    setBusy(true)
    try {
      await send('POST', '/api/replacements', { leaving: leavingIds, successor: successorId, told: told.map((p) => p.id) })
      onClose()
      await onSaved()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setBusy(false)
    }
  }
  return (
    <Modal label="Replace agents" className="dialog replace" onClose={onClose}>
      <h1>Replace agents</h1>
      <h2>Who leaves the team?</h2>
      <div className="choices">
        {people.map((p) => (
          <button key={p.id} type="button" aria-pressed={leavingIds.includes(p.id)} onClick={() => toggle(p.id)}>
            <Face person={p} size={34} /><span>{p.name}<small>{jobOf(p)}</small></span>
          </button>
        ))}
      </div>
      <label htmlFor="successor">Who takes over?</label>
      <Dropdown id="successor" value={successorId} placeholder="Choose someone of the team" options={people.filter((p) => !leavingIds.includes(p.id)).map((p) => ({ value: p.id, label: p.name, note: jobOf(p) }))} onChange={setSuccessorId} />
      {successor && leaving.length > 0 && (
        <>
          <h2>What happens when you confirm</h2>
          <ol>
            <li>{listNames(leaving)} {leaving.length === 1 ? 'is' : 'are'} asked to write {successor.name} a handover. EverTower waits for it up to 15 minutes, and you can still call it off.{silent.length > 0 && ` ${listNames(silent)} ${silent.length === 1 ? 'isn’t' : 'aren’t'} running, so there will be no handover from ${silent.length === 1 ? 'this agent' : 'them'}.`}</li>
            <li>{listNames(leaving)} {leaving.length === 1 ? 'leaves' : 'leave'} the team for good. Earlier messages stay.</li>
            <li>{told.length > 0 ? `${listNames(told)} ${told.length === 1 ? 'gets' : 'get'} this message in your name, or later if not running:` : 'Nobody else is in the team, so nobody else is told.'}</li>
          </ol>
          {told.length > 0 && <blockquote className="replace-news">{newsText(leaving, successor)}</blockquote>}
          {gapsOf(leaving, successor).map((gap) => <p key={gap} className="hint">{gap}</p>)}
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button type="button" className="quiet" onClick={onClose}>Cancel</button>
        <button type="button" className="send" disabled={busy || !successor || leaving.length === 0} onClick={() => void confirm()}>Confirm and tell everyone</button>
      </div>
    </Modal>
  )
}

/** What is still going on after the confirmation. */
export function ReplacementNotice({ replacement: { id, leaving, successor, stage, waiting }, people, onChanged }: { replacement: ReplacementState; people: Person[]; onChanged: () => Promise<void> }) {
  const [error, setError] = useState<string | null>(null)
  const named = (ids: string[]) => listNames(people.filter((p) => ids.includes(p.id)))
  const callOff = () => send('DELETE', `/api/replacements/${id}`).then(onChanged).catch((e: Error) => setError(e.message))
  return (
    <p className="notice" role="status">
      {stage === 'handover'
        ? <>{named([successor])} takes over from {named(leaving)} as soon as {named(waiting)} {waiting.length === 1 ? 'has' : 'have'} written a handover. <button type="button" className="quiet" onClick={() => void callOff()}>Call it off</button></>
        : <>{named([successor])} has taken over from {named(leaving)}. {waiting.length > 0 && `${named(waiting)} will be told when they are running.`}</>}
      {error && <span role="alert"> {error}</span>}
    </p>
  )
}
