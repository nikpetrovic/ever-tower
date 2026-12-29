import { useContext } from 'react'
import type { Person } from '../shared/types.ts'
import { DirectoryContext, Face, listNames } from './people.tsx'

const MOST_NAMES = 3

/** At the end of the messages: who is working, and who waits for the user in the console. EverTower can't know whether someone is writing. */
export function AtWork({ people }: { people: Person[] }) {
  const { states } = useContext(DirectoryContext)
  const those = (status: 'working' | 'waiting') => people.filter((p) => states.some((s) => s.personId === p.id && s.status === status))
  const working = those('working')
  const waiting = those('waiting')
  const names = (some: Person[]) => (some.length > MOST_NAMES ? `${some.length} agents` : listNames(some))
  const line = (some: Person[], text: string, isWorking: boolean) => some.length > 0 && (
    <p>
      {some.slice(0, MOST_NAMES).map((p) => <Face key={p.id} person={p} size={22} />)}
      <span className="names" title={`${names(some)} ${text}`}>{names(some)} {text}</span>
      {isWorking && <span className="dots" aria-hidden="true"><i /><i /><i /></span>}
    </p>
  )
  return (
    <div className="at-work-place">
      {working.length + waiting.length > 0 && <div className="at-work">
        {line(working, working.length > 1 ? 'are working' : 'is working', true)}
        {line(waiting, waiting.length > 1 ? 'wait for you in their consoles' : 'waits for you in the console', false)}
      </div>}
    </div>
  )
}
