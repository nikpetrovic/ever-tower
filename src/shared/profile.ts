import { shorten } from './short.ts'
import type { Item, Person, PersonState, Status } from './types.ts'

export const STATUS_TEXT: Record<Status, string> = { working: 'Working', waiting: 'Waiting for you', standby: 'Waiting', idle: 'Idle', offline: 'Offline' }

const SHORT_LENGTH = 80
const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' })
const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long' })

export const formatTime = (iso: string): string => clock.format(new Date(iso))

const describeItem = (i: Item): string => (i.kind === 'update' ? i.text : i.summary ?? shorten(i.text, SHORT_LENGTH))

export interface Profile { now: string; earlier: { at: string; text: string }[] }

export function profileOf(personId: string, items: Item[], state: PersonState, today = new Date()): Profile {
  const all = items.filter((i) => i.kind !== 'closing' && i.from.type === 'person' && i.from.personId === personId).toSorted((a, b) => b.at.localeCompare(a.at))
  // Workers have updates, which describe their work best. Liaisons don't, so all their messages and notes count.
  const hasUpdates = all.some((i) => i.kind === 'update')
  const [latest] = hasUpdates ? all.filter((i) => i.kind === 'update' || i.via === 'note' || i.summary) : all
  const history = hasUpdates ? all.filter((i) => i.kind === 'update') : all

  const status = `${STATUS_TEXT[state.status]}.`
  const isToday = latest && new Date(latest.at).toDateString() === today.toDateString()
  const time = !latest || latest.dateOnly ? '' : `${isToday ? '' : ` on ${day.format(new Date(latest.at))}`} at ${formatTime(latest.at)}`
  return {
    now: latest ? `${status} Last: ${describeItem(latest)}${time}` : status,
    earlier: history.filter((i) => i !== latest).map((i) => ({ at: i.at, text: describeItem(i) })),
  }
}

/** What someone does, with the topic that tells people with the same role apart. */
export const jobOf = ({ repo, role, assignment, covers }: Pick<Person, 'repo' | 'role' | 'assignment' | 'covers'>): string => `${covers ? `${role} for ${covers.join(', ')}` : `${repo} ${role}`}${assignment?.topic ? ` · ${assignment.topic}` : ''}`
