import type { Wait, WaitTarget } from '../shared/waits.ts'
import { PersonButton } from './people.tsx'

/** Who can't go on, and a quick way to what it depends on. */
export function Waits({ waits, onGo }: { waits: Wait[]; onGo: (target: WaitTarget) => void }) {
  if (waits.length === 0) return null
  return (
    <section className="waits" aria-label="Who is waiting">
      <h2>Who is waiting</h2>
      <ul>
        {waits.map(({ person, project, isForUser, isMissing, text, button, target }) => (
          <li key={`${person?.id ?? project} ${text}`} className={isForUser ? 'for-you' : undefined}>
            {person ? <PersonButton person={person} size={36} /> : <span className="face stranger" style={{ width: 36, height: 36 }} aria-hidden="true">?</span>}
            <span><b>{person?.name ?? project}</b>{isForUser && <small className={`pill ${isMissing ? 'missing' : 'needsYou'}`}>{isMissing ? 'Something is missing' : 'Waits for you'}</small>}<br />{text}</span>
            <button type="button" className="button" onClick={() => onGo(target)}>{button}</button>
          </li>
        ))}
      </ul>
    </section>
  )
}
