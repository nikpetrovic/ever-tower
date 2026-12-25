import { useContext } from 'react'
import type { ReactNode } from 'react'
import type { Person, Status } from '../shared/types.ts'
import { StatusTag } from './Consoles.tsx'
import { activityOf, DirectoryContext, PersonButton, useActivity } from './people.tsx'

const MOST_INTERESTING_FIRST: Status[] = ['working', 'waiting', 'standby', 'idle', 'offline']
const MAX_FACES = 3

interface HeadProps { faces: ReactNode; name: string; status: ReactNode; /** Shown in full under the mouse. */ details: string; about: string; onRemove?: () => void }

/** Always the same three rows, so that nothing jumps when someone starts working. */
function Head({ faces, name, status, details, about, onRemove }: HeadProps) {
  return (
    <div className="lane">
      {faces}
      <div className="lane-text">
        <b className="lane-row-text">{name}</b>
        <div className="lane-row-text" title={details || undefined}>{status}{details && <small>{details}</small>}</div>
        <small className="lane-row-text">{about}</small>
      </div>
      {onRemove && <button type="button" className="remove-lane" aria-label={`Remove ${name} from the lanes`} title="Remove from the lanes" onClick={onRemove}>×</button>}
    </div>
  )
}

export function LaneHead({ person, onRemove }: { person: Person; onRemove?: () => void }) {
  const { status, sessions } = useActivity(person.id)
  return <Head faces={<PersonButton person={person} size={42} />} name={person.name} status={<StatusTag status={status} />} details={sessions.join(', ')} about={`${person.repo} ${person.role}`} onRemove={onRemove} />
}

/** Everyone without a lane: the most interesting status, and who has it. */
export function OthersHead({ people, onRemove }: { people: Person[]; onRemove: () => void }) {
  const { states } = useContext(DirectoryContext)
  const activity = people.map((person) => ({ person, status: activityOf(person.id, states).status }))
  const status = MOST_INTERESTING_FIRST.find((s) => activity.some((a) => a.status === s))
  const faces = <div className="lane-faces">{people.slice(0, MAX_FACES).map((p) => <PersonButton key={p.id} person={p} size={people.length === 1 ? 42 : 30} />)}</div>
  return (
    <Head faces={faces} name="Others" status={status && <StatusTag status={status} />}
      details={status ? activity.filter((a) => a.status === status).map((a) => a.person.name).join(', ') : 'Other projects'}
      about={`${people.length} ${people.length === 1 ? 'agent' : 'agents'}`} onRemove={onRemove} />
  )
}
