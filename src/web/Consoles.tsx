import { useState } from 'react'
import { STATUS_TEXT } from '../shared/profile.ts'
import type { Console } from '../shared/types.ts'

function CopyButton({ text }: { text: string }) {
  const [label, setLabel] = useState('Copy')
  const copy = () => navigator.clipboard.writeText(text).then(() => setLabel('Copied'), () => setLabel('Select the text to copy it'))
  return <button type="button" className="quiet" onClick={() => void copy()}>{label}</button>
}

/** A person's open sessions, and how to get to each one's console. */
export function Consoles({ consoles }: { consoles: Console[] }) {
  return (
    <ul className="consoles">
      {consoles.map(({ name, status, attachId }, i) => (
        <li key={i}>
          <b>{name}</b> {status === 'working' ? <WorkingTag /> : <small>{STATUS_TEXT[status]}</small>}
          {attachId
            ? <p>To open it, run this in a terminal:<br /><code>claude attach {attachId}</code> <CopyButton text={`claude attach ${attachId}`} /></p>
            : <p>Open in its own terminal window.</p>}
        </li>
      ))}
    </ul>
  )
}

export const WorkingTag = () => <span className="working-tag">Working</span>
