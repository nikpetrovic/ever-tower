import { blockOf, needsDecision } from './requests.ts'
import type { Task } from './tasks.ts'
import type { Item, Party, Person } from './types.ts'

/** A message between an agent of a project and one outside it. */
export interface Talk { item: Item; /** Seen from the project. */ direction: 'out' | 'in'; inside: Person; outside: Party }

/** Without a task, only what was said lately says something about now. */
const LATELY_MS = 2 * 60 * 60_000

/** Someone who covers several projects belongs to none of them. */
export const isInside = (person: Person, project: string): boolean => person.repo === project && !person.covers

/** From when on messages count for a project: since its task began. */
export function sinceWhen(own: Task[], now: number): string {
  const started = own.flatMap((t) => ((t.status === 'working' || t.status === 'needsYou') && t.startedAt ? [t.startedAt] : []))
  return started.toSorted()[0] ?? new Date(now - LATELY_MS).toISOString()
}

/** Oldest first. A message that didn't arrive asks nobody. */
export function talksWithOutside(project: string, people: Person[], items: Item[], since: string): Talk[] {
  const insider = (party: Party | null) => (party?.type === 'person' ? people.find((p) => p.id === party.personId && isInside(p, project)) : undefined)
  const isAgent = (party: Party | null): party is Party => party?.type === 'person' || party?.type === 'outside'
  return items.flatMap((item): Talk[] => {
    if (item.via !== 'message' || item.delivery === 'failed' || Date.parse(item.at) < Date.parse(since) || !isAgent(item.from) || !isAgent(item.to)) return []
    const [from, to] = [insider(item.from), insider(item.to)]
    if (from && !to) return [{ item, direction: 'out', inside: from, outside: item.to }]
    return to && !from ? [{ item, direction: 'in', inside: to, outside: item.from }] : []
  }).toSorted((a, b) => Date.parse(a.item.at) - Date.parse(b.item.at))
}

const keyOf = (party: Party) => (party.type === 'person' ? `person ${party.personId}` : party.type === 'outside' ? `outside ${party.name}` : party.type)
/** The last message with each agent outside. Nobody has written back since, but only the agents know whether an answer is expected. */
export const withoutAnswer = (talks: Talk[]): Talk[] =>
  [...new Map(talks.map((t) => [keyOf(t.outside), t])).values()].toSorted((a, b) => Date.parse(b.item.at) - Date.parse(a.item.at))

/** What only the user can move on. */
export const forUser = (own: Task[], all: Task[]): Task[] => own.filter((t) => t.status === 'needsYou' || needsDecision(t, all))

/** The first task in the queue that has to wait for another one, why, and the other one. */
export function heldBack(own: Task[], all: Task[]): { task: Task; why: string; before: Task | null } | null {
  for (const task of own.filter((t) => t.status === 'waiting')) {
    const block = blockOf(task, all)
    if (block) return { task, why: block.text, before: block.before }
  }
  return null
}

export function agoText(at: string, now: number): string {
  const minutes = Math.max(0, Math.floor((now - Date.parse(at)) / 60_000))
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  return hours < 24 ? `${hours} h ago` : hours < 48 ? '1 day ago' : `${Math.floor(hours / 24)} days ago`
}
