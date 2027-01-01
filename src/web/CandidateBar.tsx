import { useContext, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { agreementState, ASK_FOR_AGREEMENT } from '../shared/agreement.ts'
import { briefersOf } from '../shared/briefing.ts'
import { writesEverywhere } from '../shared/roles.ts'
import type { Assignment, Item, NewRole, Obstacle, Person } from '../shared/types.ts'
import { employ, loadNewRoles, Refusal, send, sendMessage } from './api.ts'
import { AssignmentFields } from './Assignment.tsx'
import { addressOf, EMPTY_DRAFT, receiverFor } from './draft.ts'
import { GuestDialog } from './GuestChoice.tsx'
import { Modal } from './Modal.tsx'
import { ObstacleBox } from './Obstacle.tsx'
import { DirectoryContext } from './people.tsx'
import { RoleText } from './PersonWindow.tsx'
import { toolsText } from './RoleChange.tsx'

const obstacleOf = (e: unknown): Obstacle => (e instanceof Refusal && e.obstacle ? e.obstacle : { reason: e instanceof Error ? e.message : String(e), ways: [] })
const names = (people: Person[]) => new Intl.ListFormat('en').format(people.map((p) => p.name))
const EMPTY: Assignment = { topic: '', text: '' }

interface DialogProps { person: Person; /** The candidate is writing the assignment. */ isWriting: boolean; onWriteMyself: () => void; /** Why there is nothing from the candidate. */ hint: string | null; value: Assignment; onChange: (value: Assignment) => void; onClose: () => void; onDone: () => Promise<void> }

function EmployDialog({ person, isWriting, onWriteMyself, hint, value, onChange, onClose, onDone }: DialogProps) {
  const [id] = useState(() => crypto.randomUUID())
  const [role, setRole] = useState<NewRole | null>(null)
  const [error, setError] = useState<Obstacle | null>(null)
  const [busy, setBusy] = useState(false)
  const [tries, setTries] = useState(0)
  const { states, everyone } = useContext(DirectoryContext)
  const briefers = briefersOf(person, everyone)
  const [isBriefed, setIsBriefed] = useState(true)
  const state = states.find((s) => s.personId === person.id)
  const session = state?.consoles?.[0]?.sessionId
  /** What is left to do in the terminal. It disappears by itself once that is done. */
  const toEmploy = state?.toEmploy
  useEffect(() => {
    let isGone = false
    loadNewRoles({ project: person.repo }, person.tool ? { tool: person.tool, session: person.tool === 'pi' ? session : undefined } : undefined).then((roles) => { if (isGone) return; const found = roles.find((r) => r.name === person.role); setRole(found ?? null); if (!found) setError(obstacleOf(new Error(`The role ${person.role} no longer exists.`))) }).catch((e: unknown) => { if (!isGone) setError(obstacleOf(e)) })
    return () => { isGone = true }
  }, [person.repo, person.role, person.tool, session, tries])
  // In pi, employing approves the instructions, so they have to be there to read first.
  const isReady = !isWriting && value.text.trim() !== '' && !busy && !toEmploy && (person.tool !== 'pi' || role !== null)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!isReady) return
    setBusy(true)
    setError(null)
    try {
      await employ(person.id, { id, assignment: value, ...(isBriefed && briefers.length > 0 && { briefers: briefers.map((p) => p.id) }), ...(role?.file && { print: role.file.print }) })
      onClose()
      await onDone()
    } catch (e) {
      setError(obstacleOf(e))
      setBusy(false)
      // The file of the role may have changed.
      setTries(tries + 1)
    }
  }
  return (
    <Modal label={`Employ ${person.name}`} className="dialog" onClose={onClose}>
      <form onSubmit={(e) => void submit(e)}>
        <h1>Employ {person.name}</h1>
        {isWriting
          ? (
            <div className="writing-down" role="status">
              <p><b>{person.name} is writing down what you agreed</b> <span className="dots" aria-hidden="true"><i /><i /><i /></span></p>
              <p className="role">It appears here in a moment, and you can change it. You can also close this window and come back.</p>
              <button type="button" className="quiet" onClick={onWriteMyself}>Write it myself</button>
            </div>
          )
          : <>{hint ? <p className="error" role="status">{hint}</p> : value.text.trim() !== '' && <p className="role">From your conversation. Check it, and change what you want.</p>}<AssignmentFields value={value} onChange={onChange} /></>}
        <dl className="facts"><dt>May use</dt><dd>{role ? toolsText(role.tools) : '…'}</dd></dl>
        {person.tool === 'pi' && <p className="hint"><b>pi doesn’t ask before it acts.</b> Once employed, {person.name} changes files and runs commands without your approval, as far as the role allows it.</p>}
        {person.tool === 'copilot' && <p className="hint">Copilot asks in its terminal before many actions. Answer it there.</p>}
        {/* While the assignment is being written, the session has to stay open. */ toEmploy && !isWriting && <ObstacleBox obstacle={toEmploy} />}
        {role?.file && <details><summary>Instructions of the role</summary><RoleText file={role.file} once /></details>}
        {role && person.tool !== 'pi' && !writesEverywhere(role.tools) && <p className="hint">The file of this role doesn’t allow messages to every other agent. For that, add SendMessage, ListAgents, send_message and mcp__ever-tower__send_message to its tools before you employ them.</p>}
        {briefers.length > 0 && (
          <div className="briefing">
            <label className="check"><input type="checkbox" checked={isBriefed} onChange={(e) => setIsBriefed(e.target.checked)} /> {names(briefers)} will brief {person.name}</label>
            <p className="hint">EverTower asks {briefers.length === 1 ? 'for that' : 'each of them'} in your name, and {person.name} then gives you one short summary. Whoever isn’t running, or can’t write to others yet, does it later. It costs one answer of each.</p>
          </div>
        )}
        <p className="role hint">{person.name} remembers this conversation, and starts to work at once. The assignment is an instruction, not a lock: what {person.name} can do is decided by the role.</p>
        {error && <div role="alert"><ObstacleBox obstacle={error} /></div>}
        <div className="actions">
          <button type="button" onClick={onClose}>Keep talking</button>
          <button type="submit" className="primary" disabled={!isReady}>{busy ? 'Employing…' : 'Employ'}</button>
        </div>
      </form>
    </Modal>
  )
}

/** What the user has changed, and which version of the candidate it belongs to. */
export interface TypedAssignment { basis: string; value: Assignment }

/** What the user can decide while getting to know someone. */
export function CandidateBar({ person, chat, items: all, guests, typed, onTyped, onChanged }: { person: Person; /** Colleagues in the conversation. */ guests: string[]; typed: TypedAssignment | undefined; onTyped: (typed: TypedAssignment) => void; chat: string; items: Item[]; onChanged: () => Promise<void> }) {
  const { states, everyone } = useContext(DirectoryContext)
  const before = everyone.find((p) => p.id === person.succeeds)
  const [open, setOpen] = useState<'employ' | 'end' | 'guests' | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<Obstacle | null>(null)
  // What is said between the user and a colleague here is no agreement with the candidate.
  const isTheirs = (p: Item['from'] | null) => p?.type === 'person' && p.personId === person.id
  const items = all.filter((i) => isTheirs(i.from) || isTheirs(i.to))
  const { agreed, isOpen, isUnclear, failed, ...now } = agreementState(items)
  /** What there was when it was asked, until the page has the question itself. */
  const [askedAt, setAskedAt] = useState<number | null>(null)
  const isWriting = now.isWriting || askedAt === items.length
  /** What was there when the user began to write it alone. What the candidate writes then doesn't replace it. */
  const [own, setOwn] = useState<string | null>(null)
  const basis = own ?? JSON.stringify(agreed)
  // A newer version from the candidate replaces what was typed for the one before.
  const changed = typed?.basis === basis ? typed.value : null
  const receiver = receiverFor(person, EMPTY_DRAFT, states)
  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await work()
    } catch (e) {
      setError(obstacleOf(e))
    } finally {
      setBusy(false)
    }
  }
  const ask = () => run(async () => {
    setAskedAt(items.length)
    try {
      await sendMessage({ id: crypto.randomUUID(), to: [addressOf(receiver)], text: ASK_FOR_AGREEMENT, urgent: false, answers: null, audience: null, chat })
    } catch (e) {
      setAskedAt(null)
      throw e
    }
  })
  /** The candidate writes the assignment first, when something was said since the last one. */
  const openEmploy = () => {
    setOpen('employ')
    if (isOpen && !isWriting && !changed && receiver.session !== null) void ask()
  }
  const hint = failed ? `${person.name} couldn’t be asked: ${failed} You can write it yourself.`
    : receiver.session === null && isOpen ? `${person.name} isn’t running, so you have to write it yourself.`
      : isUnclear ? `${person.name} has answered, but not with an assignment. Look at the conversation, or write it yourself.` : null
  const end = () => run(async () => {
    await send('DELETE', `/api/candidates/${person.id}`)
    setOpen(null)
    await onChanged()
  })
  return (
    <section className="candidate-bar" aria-label={`Decide about ${person.name}`}>
      <p><b>Not employed yet.</b> {agreed ? 'The assignment is written down. You can change it before you employ.' : `Talk about the goal and the limits. When you agree, click “Employ…”: ${person.name} then writes the assignment from your conversation, and you check it.`}{before && ` Once employed, ${person.name} takes over from ${before.name}.`}</p>
      <div className="actions">
        <button type="button" disabled={busy} onClick={() => setOpen('guests')}>{guests.length > 0 ? `Colleagues here (${guests.length})…` : 'Invite colleagues…'}</button>
        <button type="button" disabled={busy} onClick={() => setOpen('end')}>Don’t employ</button>
        <button type="button" className="primary" disabled={busy} onClick={openEmploy}>Employ…</button>
      </div>
      {error && open === null && <div role="alert"><ObstacleBox obstacle={error} /></div>}
      {open === 'employ' && <EmployDialog person={person} isWriting={isWriting && own === null} onWriteMyself={() => setOwn(JSON.stringify(agreed))} hint={own === null && !changed ? (error ? `${person.name} couldn’t be asked: ${error.reason} You can write it yourself.` : hint) : null} value={changed ?? agreed ?? (before?.assignment ? { topic: before.assignment.topic, text: before.assignment.text } : EMPTY)} onChange={(value) => onTyped({ basis, value })} onClose={() => setOpen(null)} onDone={onChanged} />}
      {open === 'guests' && <GuestDialog candidate={person} guests={guests} onClose={() => setOpen(null)} onDone={onChanged} />}
      {open === 'end' && (
        <Modal label={`Don’t employ ${person.name}`} className="dialog" onClose={() => setOpen(null)}>
          <h1>Don’t employ {person.name}?</h1>
          {person.tool === 'pi' ? <p>This conversation disappears from EverTower. pi stays open in its terminal and gets all its tools back. Type <code>/quit</code> there to end it.</p> : person.tool === 'copilot' ? <p>This conversation disappears from EverTower. Copilot stays open in its terminal. Type <code>/exit</code> there to end it.</p> : <p>The session ends, and this conversation disappears from EverTower.</p>}
          {error && <div role="alert"><ObstacleBox obstacle={error} /></div>}
          <div className="actions">
            <button type="button" onClick={() => setOpen(null)}>Keep talking</button>
            <button type="button" className="danger" disabled={busy} onClick={() => void end()}>{busy ? 'Ending…' : 'End the conversation'}</button>
          </div>
        </Modal>
      )}
    </section>
  )
}
