import type { Draft, DraftReceiver } from './draft.ts'

/** Shown only for people with several open sessions. */
export function SessionChoice({ receiver: { person, sessions, session }, draft, onDraft }: { receiver: DraftReceiver; draft: Draft; onDraft: (draft: Draft) => void }) {
  if (sessions.length < 2) return null
  return (
    <select aria-label={`Session of ${person.name}`} value={session ?? ''} onChange={(e) => onDraft({ ...draft, sessions: { ...draft.sessions, [person.id]: e.target.value } })}>
      <option value="" disabled>Choose a session</option>
      {sessions.map((s) => <option key={s}>{s}</option>)}
    </select>
  )
}
