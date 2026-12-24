import type { Draft, DraftReceiver } from './draft.ts'

/** Shown only when there is something to choose. */
export function SessionChoice({ receiver: { person, sessions, session, closed }, draft, onDraft }: { receiver: DraftReceiver; draft: Draft; onDraft: (draft: Draft) => void }) {
  if (sessions.length === 0 || (sessions.length === 1 && !closed)) return null
  return (
    <>
    <select aria-label={`Session of ${person.name}`} value={session ?? ''} onChange={(e) => onDraft({ ...draft, sessions: { ...draft.sessions, [person.id]: e.target.value } })}>
      <option value="" disabled>Choose a session</option>
      {sessions.map((s) => <option key={s}>{s}</option>)}
    </select>
    {closed && <p className="error">“{closed}” is closed. Choose another session.</p>}
    </>
  )
}
