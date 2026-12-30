import { Dropdown } from './Dropdown.tsx'
import type { Draft, DraftReceiver } from './draft.ts'

/** Shown only when there is something to choose. */
export function SessionChoice({ receiver: { person, sessions, session, closed }, draft, onDraft }: { receiver: DraftReceiver; draft: Draft; onDraft: (draft: Draft) => void }) {
  if (sessions.length === 0 || (sessions.length === 1 && !closed)) return null
  return (
    <>
    <Dropdown label={`Session of ${person.name}`} value={session ?? ''} placeholder="Choose a session" options={sessions.map((s) => ({ value: s, label: s }))} onChange={(next) => onDraft({ ...draft, sessions: { ...draft.sessions, [person.id]: next } })} />
    {closed && <p className="error">“{closed}” is closed. Choose another session.</p>}
    </>
  )
}
