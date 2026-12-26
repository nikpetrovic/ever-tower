import { useContext, useState } from 'react'
import { findSecrets } from '../shared/mask.ts'
import { profileOf } from '../shared/profile.ts'
import type { Item } from '../shared/types.ts'
import { receiverFor, receiversOf } from './draft.ts'
import type { Draft, DraftReceiver } from './draft.ts'
import { Modal } from './Modal.tsx'
import { DirectoryContext, Face } from './people.tsx'
import { SessionChoice } from './SessionChoice.tsx'

interface Props {
  draft: Draft
  /** Everything in the feed, to show what the agents are doing. */
  feed: Item[]
  busy: boolean
  error: string | null
  onDraft: (draft: Draft) => void
  onClose: () => void
  onSend: (receivers: DraftReceiver[]) => void
}

/** The last stop before agents are interrupted: the exact text, and who gets it. */
export function UrgentDialog({ draft, feed, busy, error, onDraft, onClose, onSend }: Props) {
  const { people, states } = useContext(DirectoryContext)
  const [tagged] = useState<ReadonlySet<string>>(() => new Set(receiversOf(draft, people, states).map((r) => r.person.id)))
  const [ticked, setTicked] = useState(tagged)
  const all = people.map((p) => receiverFor(p, draft, states))
  // There is nothing to interrupt when someone is offline, so only a tag wakes them.
  const canGet = (r: DraftReceiver) => !r.blocked && (r.sessions.length > 0 || (r.asleep !== undefined && tagged.has(r.person.id)))
  const running = all.filter(canGet)
  const absent = all.filter((r) => !canGet(r) && !r.blocked)
  const blocked = all.filter((r) => r.blocked)
  const chosen = running.filter((r) => ticked.has(r.person.id))
  const toggle = (id: string) => setTicked(new Set(ticked.has(id) ? [...ticked].filter((t) => t !== id) : [...ticked, id]))
  const doing = (id: string) => profileOf(id, feed, states.find((s) => s.personId === id)!).now
  return (
    <Modal label="Interrupt agents?" className="dialog" onClose={onClose}>
      <h1>Interrupt agents?</h1>
      <p>Each agent you tick is asked to stop at the next safe point and report to you.</p>
      <blockquote>{draft.text}</blockquote>
      {findSecrets(draft.text).length > 0 && <p className="error">This looks like it contains a password or key. The agents will see it.</p>}
      <ul className="agents">
        {running.map((r) => (
          <li key={r.person.id}>
            <label>
              <input type="checkbox" aria-label={r.person.name} checked={ticked.has(r.person.id)} onChange={() => toggle(r.person.id)} />
              <Face person={r.person} size={36} />
              <span><b>{r.person.name}</b><small>{r.asleep ? 'Offline. This wakes them up.' : doing(r.person.id)}</small></span>
            </label>
            {ticked.has(r.person.id) && <SessionChoice receiver={r} draft={draft} onDraft={onDraft} />}
          </li>
        ))}
      </ul>
      {absent.length > 0 && <p className="role">Not running: {absent.map((r) => r.person.name).join(', ')}</p>}
      {blocked.length > 0 && <p className="error">Role not active, so nothing is sent to: {blocked.map((r) => r.person.name).join(', ')}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button type="button" onClick={onClose}>Cancel</button>
        <button type="button" className="primary urgent" disabled={busy || chosen.length === 0 || chosen.some((r) => r.session === null)} onClick={() => onSend(chosen)}>
          {busy ? 'Sending…' : `Interrupt ${chosen.length} agent${chosen.length === 1 ? '' : 's'}`}
        </button>
      </div>
    </Modal>
  )
}
