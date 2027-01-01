import { useContext } from 'react'
import { STATUS_TEXT } from '../shared/profile.ts'
import type { Console } from '../shared/types.ts'
import { Dropdown } from './Dropdown.tsx'
import type { Draft, DraftReceiver } from './draft.ts'
import { DirectoryContext } from './people.tsx'

const placeOf = ({ attachId }: Console) => (attachId ? 'in the background' : 'in a terminal')

/** What the user has to know about the choice, in one or two sentences. */
function why({ person, sessions, session, closed, lost, isDefault }: DraftReceiver): string {
  if (closed) return `“${closed}” is closed. Choose another session.`
  const question = lost ? `“${lost}” is closed. Which session should get your messages now?` : `${person.name} has ${sessions.length} open sessions. Which one should get your messages?`
  if (session === null) return question
  return isDefault ? `${question} Until you choose, it’s “${session}”.` : 'This goes to the session that asked. You can choose another one.'
}

/** Asks which of several open sessions gets the messages. Shown only until that is clear. */
export function SessionChoice({ receiver, draft, onDraft }: { receiver: DraftReceiver; draft: Draft; onDraft: (draft: Draft) => void }) {
  const { states, chooseSession } = useContext(DirectoryContext)
  const { person, sessions, session, closed, lost } = receiver
  if (!needsChoice(receiver)) return null
  const consoles = states.find((s) => s.personId === person.id)?.consoles
  const consoleOf = (name: string) => consoles?.find((c) => c.name === name)
  const choose = (name: string) => {
    chooseSession?.(person.id, name)
    onDraft({ ...draft, sessions: { ...draft.sessions, [person.id]: name } })
  }
  if (lost && sessions.length === 1) {
    const place = consoleOf(session!)
    return <p className="session-choice" role="status">“{lost}” is closed. Your messages now go to “{session}”{place && `, ${placeOf(place)}`}. <button type="button" className="quiet" onClick={() => choose(session!)}>OK</button></p>
  }
  const options = sessions.map((name) => {
    const at = consoleOf(name)
    return { value: name, label: name, note: at && `${placeOf(at)}, ${STATUS_TEXT[at.status].toLowerCase()}` }
  })
  return (
    <div className="session-choice">
      <p className={closed ? 'error' : undefined}>{why(receiver)}</p>
      <Dropdown label={`Session of ${person.name}`} value={receiver.isDefault ? '' : session ?? ''} placeholder="Choose a session" options={options} onChange={choose} />
      <small>Your choice is remembered. You can change it in the profile of {person.name}.</small>
    </div>
  )
}

/** Whether there is something to choose, or to know about a session that is gone. */
export const needsChoice = ({ sessions, closed, lost, isSettled }: DraftReceiver): boolean =>
  sessions.length > 0 && !isSettled && (sessions.length > 1 || closed !== null || lost !== undefined)
