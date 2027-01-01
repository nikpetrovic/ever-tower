import { useContext } from 'react'
import { jobOf } from '../shared/profile.ts'
import type { ComponentProps, KeyboardEvent, MouseEvent, ReactNode } from 'react'
import type { Person, Status } from '../shared/types.ts'
import { StatusTag } from './Consoles.tsx'
import { ManySessions } from './Duplicates.tsx'
import { RoleOff } from './Obstacle.tsx'
import { useStatusChanges } from './useStatusChanges.ts'
import { activityOf, describing, DirectoryContext, PersonButton, useActivity } from './people.tsx'

const MOST_INTERESTING_FIRST: Status[] = ['working', 'waiting', 'standby', 'idle', 'offline']
const MAX_FACES = 3
const rank = (status: Status) => MOST_INTERESTING_FIRST.indexOf(status)

interface HeadProps { faces: ReactNode; name: string; count?: number; status?: Status; /** Whose status it is. */ whose: string; /** Shown in full under the mouse. */ about: string; onOpen?: () => void; onRemove?: () => void; children?: ReactNode; /** Next to the status. */ note?: ReactNode; box?: ComponentProps<'div'> & { 'data-lane'?: string } }

/** Always the same three rows (name, status, what it is about), so that nothing jumps when someone starts working. */
function Head({ faces, name, count, status, whose, about, onOpen, onRemove, children, note, box }: HeadProps) {
  const changes = useStatusChanges(status, whose)
  const label = <>{name}{count !== undefined && ` (${count})`}</>
  return (
    <div {...box} className={`lane ${box?.className ?? ''}`.trim()}>
      {changes > 0 && <i key={changes} className={`lane-flash ${status ?? ''}`} />}
      {faces}
      <div className="lane-text">
        <b className="lane-row-text">{onOpen ? <button type="button" className="open-lane" aria-haspopup="dialog" title="Choose lanes" onClick={onOpen}>{label}</button> : label}</b>
        <div className="lane-row-text">{status && <StatusTag status={status} changes={changes} />}{note}</div>
        <small className="lane-row-text" title={about}>{about}</small>
      </div>
      {onRemove && <button type="button" className="remove-lane" aria-label={`Remove ${name} from the lanes`} title="Remove from the lanes" onClick={onRemove}>×</button>}
      {children}
    </div>
  )
}

interface LaneHeadProps { person: Person; onRemove?: () => void; /** Moves the lane one place. Without it there is nowhere to go. */ onStep?: (by: number) => void; box?: HeadProps['box'] }

export function LaneHead({ person, onRemove, onStep, box }: LaneHeadProps) {
  const onKeyDown = (e: KeyboardEvent) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
    if (!by) return
    e.preventDefault()
    onStep?.(by)
  }
  const { status, sessions } = useActivity(person.id)
  const { states } = useContext(DirectoryContext)
  const about = describing(person, sessions).join(', ') || jobOf(person)
  return <Head faces={<PersonButton person={person} size={42} />} name={person.name} status={status} whose={person.id} about={about} onRemove={onRemove} note={<>{states.some((s) => s.personId === person.id && s.roleProblem) && <RoleOff />}<ManySessions person={person} /></>} box={{ ...box, 'data-lane': person.id }}>
    {onStep && <button type="button" className="move-lane" aria-label={`Move ${person.name}`} title="Drag to move the lane, or use the arrow keys" onKeyDown={onKeyDown}><svg viewBox="0 0 10 16" width="10" height="16" aria-hidden="true">{[2, 8].flatMap((x) => [3, 8, 13].map((y) => <circle key={`${x} ${y}`} cx={x} cy={y} r="1.4" />))}</svg></button>}
  </Head>
}

/** Everyone without a lane: the most interesting status, and all names, beginning with those who have it. */
export function OthersHead({ people, onChoose, onRemove, children }: { people: Person[]; onChoose: () => void; onRemove: () => void; children?: ReactNode }) {
  const { states } = useContext(DirectoryContext)
  const activity = people.map((person) => ({ person, status: activityOf(person.id, states).status }))
  const status = MOST_INTERESTING_FIRST.find((s) => activity.some((a) => a.status === s))
  const names = activity.toSorted((a, b) => rank(a.status) - rank(b.status)).map((a) => a.person.name).join(', ')
  const faces = <div className="lane-faces">{people.slice(0, MAX_FACES).map((p) => <PersonButton key={p.id} person={p} size={people.length === 1 ? 42 : 30} />)}</div>
  // The name is the button for the keyboard; with the mouse, everything around the photos and × works too.
  const onClick = (e: MouseEvent<HTMLElement>) => { if (!(e.target as Element).closest('button')) onChoose() }
  return (
    <Head faces={faces} name="Others" count={people.length} status={status} whose={people.map((p) => p.id).join()}
      about={names || 'Other projects'} onOpen={onChoose} onRemove={onRemove} box={{ onClick, className: 'openable' }}>{children}</Head>
  )
}
