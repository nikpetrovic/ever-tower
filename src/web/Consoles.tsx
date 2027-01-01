import { useContext, useState } from 'react'
import { STATUS_TEXT } from '../shared/profile.ts'
import type { Console, PersonState, Status } from '../shared/types.ts'
import { DirectoryContext } from './people.tsx'

export function CopyButton({ text }: { text: string }) {
  const [label, setLabel] = useState('Copy')
  const copy = () => navigator.clipboard.writeText(text).then(() => setLabel('Copied'), () => setLabel('Select the text to copy it'))
  return <button type="button" className="quiet" onClick={() => void copy()}>{label}</button>
}

/** A person's open sessions, and how to get to each one's console. */
export function Consoles({ consoles, state, onSomeoneElse }: { consoles: Console[]; /** Missing where nobody writes to them yet. */ state?: PersonState; onSomeoneElse?: (console: Console) => void }) {
  const { chooseSession } = useContext(DirectoryContext)
  const isChosen = (name: string) => state?.chosen?.isOpen === true && state.chosen.name === name
  return (
    <ul className="consoles">
      {consoles.map(({ name, status, attachId, sessionId }, i) => (
        <li key={i}>
          <b>{name}</b> <StatusTag status={status} />
          {attachId
            ? <p>To open it, run this in a terminal:<br /><code>claude attach {attachId}</code> <CopyButton text={`claude attach ${attachId}`} /><br />It runs in the background, also when EverTower is stopped. This ends it, and keeps the history:<br /><code>claude stop {attachId}</code> <CopyButton text={`claude stop ${attachId}`} /></p>
            : <p>Open in its own terminal window.</p>}
          {state && consoles.length > 1 && (isChosen(name) ? <p><b>Your messages go here.</b></p> : <button type="button" className="quiet" onClick={() => chooseSession?.(state.personId, name)}>Send my messages here</button>)}
          {onSomeoneElse && sessionId && <button type="button" className="quiet" onClick={() => onSomeoneElse(consoles[i]!)}>This is someone else…</button>}
        </li>
      ))}
    </ul>
  )
}

/** Stands out for a moment with every change it is told about. */
export const StatusTag = ({ status, changes = 0 }: { status: Status; changes?: number }) =>
  <span key={changes} className={`status ${status} ${changes > 0 ? 'changed' : ''}`.trim()}>{STATUS_TEXT[status]}</span>
