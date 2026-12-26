import { useContext, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { agreementIn, ASK_FOR_AGREEMENT } from '../shared/agreement.ts'
import type { Assignment, Item, NewRole, Obstacle, Person } from '../shared/types.ts'
import { employ, loadNewRoles, Refusal, send, sendMessage } from './api.ts'
import { AssignmentFields } from './Assignment.tsx'
import { addressOf, EMPTY_DRAFT, receiverFor } from './draft.ts'
import { Modal } from './Modal.tsx'
import { ObstacleBox } from './Obstacle.tsx'
import { DirectoryContext } from './people.tsx'
import { toolsText } from './RoleChange.tsx'

const obstacleOf = (e: unknown): Obstacle => (e instanceof Refusal && e.obstacle ? e.obstacle : { reason: e instanceof Error ? e.message : String(e), ways: [] })
const EMPTY: Assignment = { topic: '', text: '' }

interface DialogProps { person: Person; value: Assignment; onChange: (value: Assignment) => void; onClose: () => void; onDone: () => Promise<void> }

function EmployDialog({ person, value, onChange, onClose, onDone }: DialogProps) {
  const [id] = useState(() => crypto.randomUUID())
  const [role, setRole] = useState<NewRole | null>(null)
  const [error, setError] = useState<Obstacle | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let isGone = false
    loadNewRoles(person.repo).then((roles) => { if (!isGone) setRole(roles.find((r) => r.name === person.role) ?? null) }).catch((e: unknown) => { if (!isGone) setError(obstacleOf(e)) })
    return () => { isGone = true }
  }, [person.repo, person.role])
  const isReady = value.text.trim() !== '' && !busy
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!isReady) return
    setBusy(true)
    setError(null)
    try {
      await employ(person.id, { id, assignment: value })
      onClose()
      await onDone()
    } catch (e) {
      setError(obstacleOf(e))
      setBusy(false)
    }
  }
  return (
    <Modal label={`Employ ${person.name}`} className="dialog" onClose={onClose}>
      <form onSubmit={(e) => void submit(e)}>
        <h1>Employ {person.name}</h1>
        <AssignmentFields value={value} onChange={onChange} />
        <dl className="facts"><dt>May use</dt><dd>{role ? toolsText(role.tools) : '…'}</dd></dl>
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
export function CandidateBar({ person, chat, items, typed, onTyped, onChanged }: { person: Person; typed: TypedAssignment | undefined; onTyped: (typed: TypedAssignment) => void; chat: string; items: Item[]; onChanged: () => Promise<void> }) {
  const { states, everyone } = useContext(DirectoryContext)
  const before = everyone.find((p) => p.id === person.succeeds)
  const [open, setOpen] = useState<'employ' | 'end' | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<Obstacle | null>(null)
  const agreed = items.filter((i) => i.from.type === 'person').flatMap((i) => agreementIn(i.text) ?? []).at(-1) ?? null
  const basis = JSON.stringify(agreed)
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
  const ask = () => run(() => sendMessage({ id: crypto.randomUUID(), to: [addressOf(receiver)], text: ASK_FOR_AGREEMENT, urgent: false, answers: null, audience: null, chat }))
  const end = () => run(async () => {
    await send('DELETE', `/api/candidates/${person.id}`)
    setOpen(null)
    await onChanged()
  })
  return (
    <section className="candidate-bar" aria-label={`Decide about ${person.name}`}>
      <p><b>Not employed yet.</b> {agreed ? 'The assignment is written down. You can change it before you employ.' : 'Talk about the goal and the limits. For now, only reading the project is possible.'}{before && ` Once employed, ${person.name} takes over from ${before.name}.`}</p>
      <div className="actions">
        <button type="button" disabled={busy} onClick={() => setOpen('end')}>Don’t employ</button>
        <button type="button" disabled={busy || receiver.session === null} onClick={() => void ask()}>Write down what we agreed</button>
        <button type="button" className={agreed ? 'primary' : ''} disabled={busy} onClick={() => setOpen('employ')}>Employ…</button>
      </div>
      {error && <div role="alert"><ObstacleBox obstacle={error} /></div>}
      {open === 'employ' && <EmployDialog person={person} value={changed ?? agreed ?? (before?.assignment ? { topic: before.assignment.topic, text: before.assignment.text } : EMPTY)} onChange={(value) => onTyped({ basis, value })} onClose={() => setOpen(null)} onDone={onChanged} />}
      {open === 'end' && (
        <Modal label={`Don’t employ ${person.name}`} className="dialog" onClose={() => setOpen(null)}>
          <h1>Don’t employ {person.name}?</h1>
          <p>The session ends, and this conversation disappears from EverTower.</p>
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
