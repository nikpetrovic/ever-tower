import { createContext, useContext } from 'react'
import { STATUS_TEXT } from '../shared/profile.ts'
import type { Item, Party, Person, PersonState, SignalState, Status } from '../shared/types.ts'
import { SIGNAL_NAME } from '../shared/signal.ts'
import { SignalFace } from './SignalFace.tsx'
import { useStatusChanges } from './useStatusChanges.ts'

export interface Directory { /** Whom the user can write to. */ people: Person[]; /** Also those who are former, whose messages stay. */ everyone: Person[]; states: PersonState[]; yourPhoto: string | null; openPerson: (id: string) => void; /** Shows one message with a place to answer it. */ openMessage?: (id: string) => void; /** Which open session of someone gets all messages from now on. */ chooseSession?: (personId: string, session: string) => void; /** Lets the user choose which of someone's open sessions stays. */ showSessions?: (personId: string) => void; /** Whether replies are suggested. */ suggests?: boolean; /** The user's phone. */ signal?: SignalState | undefined }
export const DirectoryContext = createContext<Directory>({ people: [], everyone: [], states: [], yourPhoto: null, openPerson: () => {} })

export function useParty(party: Party | null): { person: Person | undefined; name: string } {
  const { everyone } = useContext(DirectoryContext)
  const person = party?.type === 'person' ? everyone.find((p) => p.id === party.personId) : undefined
  return { person, name: person?.name ?? (party?.type === 'outside' ? party.name : party?.type === 'you' ? 'You' : 'Unknown') }
}

const list = new Intl.ListFormat('en-GB')

export const listNames = (people: Pick<Person, 'name'>[]): string => list.format(people.map((p) => p.name))

/** Who got a message: "everyone", or the names. */
export function useRecipients({ to, copies, outgoing }: Item): string {
  const { everyone } = useContext(DirectoryContext)
  if (copies && outgoing?.audience) return 'everyone'
  if (to?.type === 'outside') return to.name
  return list.format((copies ?? [{ to }]).map((c) => everyone.find((p) => c.to?.type === 'person' && p.id === c.to.personId)?.name ?? 'Unknown'))
}

/** What a person is doing and in which sessions, so that the user finds the right console. Work comes before everything else. */
export function activityOf(personId: string, states: PersonState[]): { status: Status; sessions: string[] } {
  const state = states.find((s) => s.personId === personId)
  const consoles = state?.consoles ?? []
  const status = consoles.some((c) => c.status === 'working') ? 'working' : state?.status ?? 'offline'
  return { status, sessions: consoles.filter((c) => c.status === status).map((c) => c.name) }
}

export const useActivity = (personId: string) => activityOf(personId, useContext(DirectoryContext).states)

const plain = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, ' ')

/** Session names that say more than the role; a liaison's session is only named after it. */
export const describing = (person: Person, sessions: string[]) => sessions.filter((s) => plain(s) !== plain(`${person.repo} ${person.role}`))

export function Face({ person, size }: { person: Person; size: number }) {
  const { states } = useContext(DirectoryContext)
  const status = states.find((s) => s.personId === person.id)?.status ?? 'offline'
  const changes = useStatusChanges(status, person.id)
  return (
    <span className="face" title={STATUS_TEXT[status]}>
      <img src={person.photo} alt="" width={size} height={size} />
      <i key={changes} className={`dot ${status} ${changes > 0 ? 'changed' : ''}`.trim()} />
    </span>
  )
}

const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
export const formatDay = (iso: string): string => day.format(new Date(iso))

/** Someone new, who does the work of a person that couldn't come back. */
export const Reincarnated = ({ person: { tookOver } }: { person: Person }) =>
  tookOver && <span className="status reincarnated" title={`Took over from ${tookOver.name} on ${formatDay(tookOver.at)}`}>Reincarnated</span>

/** A face that opens the person's profile. */
export function PersonButton({ person, size }: { person: Person; size: number }) {
  const { openPerson } = useContext(DirectoryContext)
  return <button type="button" className="person" aria-label={`Open profile of ${person.name}`} onClick={() => openPerson(person.id)}><Face person={person} size={size} /></button>
}

export function YourFace({ size }: { size: number }) {
  const { yourPhoto } = useContext(DirectoryContext)
  return yourPhoto ? <span className="face stranger"><img src={yourPhoto} alt="" width={size} height={size} /></span>
    : <span className="face stranger" style={{ width: size, height: size }} aria-hidden="true">Y</span>
}

export function PartyFace({ party, size }: { party: Party; size: number }) {
  const { person, name } = useParty(party)
  if (party.type === 'outside' && party.name === SIGNAL_NAME) return <SignalFace size={size} />
  if (person) return <PersonButton person={person} size={size} />
  if (party.type === 'you') return <YourFace size={size} />
  return <span className="face stranger" style={{ width: size, height: size }} aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>
}
