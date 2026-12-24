import { createContext, useContext } from 'react'
import type { Party, Person, PersonState, Status } from '../shared/types.ts'

export interface Directory { people: Person[]; states: PersonState[] }
export const DirectoryContext = createContext<Directory>({ people: [], states: [] })

export const STATUS_TEXT: Record<Status, string> = { working: 'Working', waiting: 'Waiting for you', idle: 'Idle', offline: 'Not running' }

export function useParty(party: Party | null): { person: Person | undefined; name: string } {
  const { people } = useContext(DirectoryContext)
  const person = party?.type === 'person' ? people.find((p) => p.id === party.personId) : undefined
  return { person, name: person?.name ?? (party?.type === 'outside' ? party.name : party?.type === 'you' ? 'you' : 'Unknown') }
}

export function Face({ person, size }: { person: Person; size: number }) {
  const { states } = useContext(DirectoryContext)
  const status = states.find((s) => s.personId === person.id)?.status ?? 'offline'
  return (
    <span className="face" title={STATUS_TEXT[status]}>
      <img src={person.photo} alt="" width={size} height={size} />
      <i className={`dot ${status}`} />
    </span>
  )
}

export function PartyFace({ party, size }: { party: Party; size: number }) {
  const { person, name } = useParty(party)
  if (person) return <Face person={person} size={size} />
  return <span className="face stranger" style={{ width: size, height: size }} aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>
}
