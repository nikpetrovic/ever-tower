import { useContext } from 'react'
import type { ReactNode } from 'react'
import type { Person, Status } from '../shared/types.ts'
import { StatusTag } from './Consoles.tsx'
import { activityOf, describing, DirectoryContext, PersonButton, useActivity } from './people.tsx'

const MOST_INTERESTING_FIRST: Status[] = ['working', 'waiting', 'standby', 'idle', 'offline']
const MAX_FACES = 3

interface HeadProps { faces: ReactNode; name: string; count?: number; status?: Status; /** Shown in full under the mouse. */ about: string; onRemove?: () => void }

/** Always the same three rows (name, status, what it is about), so that nothing jumps when someone starts working. */
function Head({ faces, name, count, status, about, onRemove }: HeadProps) {
  return (
    <div className="lane">
      {faces}
      <div className="lane-text">
        <b className="lane-row-text">{name}{count !== undefined && ` (${count})`}</b>
        <div className="lane-row-text">{status && <StatusTag status={status} />}</div>
        <small className="lane-row-text" title={about}>{about}</small>
      </div>
      {onRemove && <button type="button" className="remove-lane" aria-label={`Remove ${name} from the lanes`} title="Remove from the lanes" onClick={onRemove}>×</button>}
    </div>
  )
}

export function LaneHead({ person, onRemove }: { person: Person; onRemove?: () => void }) {
  const { status, sessions } = useActivity(person.id)
  const about = describing(person, sessions).join(', ') || `${person.repo} ${person.role}`
  return <Head faces={<PersonButton person={person} size={42} />} name={person.name} status={status} about={about} onRemove={onRemove} />
}

/** Everyone without a lane: the most interesting status, and who has it. */
export function OthersHead({ people, onRemove }: { people: Person[]; onRemove: () => void }) {
  const { states } = useContext(DirectoryContext)
  const activity = people.map((person) => ({ person, status: activityOf(person.id, states).status }))
  const status = MOST_INTERESTING_FIRST.find((s) => activity.some((a) => a.status === s))
  const faces = <div className="lane-faces">{people.slice(0, MAX_FACES).map((p) => <PersonButton key={p.id} person={p} size={people.length === 1 ? 42 : 30} />)}</div>
  return (
    <Head faces={faces} name="Others" count={people.length} status={status}
      about={activity.filter((a) => a.status === status).map((a) => a.person.name).join(', ') || 'Other projects'} onRemove={onRemove} />
  )
}
