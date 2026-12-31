import type { Item, Party, Person } from '../shared/types.ts'

/** Who has a lane, from left to right, and whether everyone else shares "Others". Null, the start, is a lane for everyone. */
export interface LaneChoice { lanes: string[]; others: boolean; /** Only the order was changed, so agents added later get a lane too. */ everyone?: boolean; /** Who was there at that time. Missing in older choices. */ known?: string[] }
export interface LanePlan { shown: Person[]; /** People without a lane. */ rest: Person[]; others: boolean }
/** The people with a lane, from left to right. "Others" comes after them. */
export interface LaneOrder { ids: string[]; others: boolean; /** Who does the work of someone former now. Their messages are in that lane. */ heirs?: ReadonlyMap<string, string> }
export interface LaneSpan { from: number; to: number; arrow: 'left' | 'right' | null }

/** Reads a choice the browser has remembered. */
export function parseChoice(stored: string): LaneChoice | null {
  try {
    const value: unknown = JSON.parse(stored)
    if (typeof value !== 'object' || value === null || !('lanes' in value) || !('others' in value)) return null
    const { lanes, others } = value
    const known = 'known' in value && Array.isArray(value.known) && value.known.every((k) => typeof k === 'string') ? value.known : undefined
    return Array.isArray(lanes) && lanes.every((l) => typeof l === 'string') && typeof others === 'boolean' ? { lanes, others, ...('everyone' in value && value.everyone === true && { everyone: true }), ...(known && { known }) } : null
  } catch {
    return null
  }
}

/** Someone who came after the lanes were chosen gets one too, until the user removes it. An older choice doesn't say who was there, so everyone employed in EverTower counts as new. */
export function withNewcomers(people: Person[], choice: LaneChoice | null): LaneChoice | null {
  if (!choice || !choice.lanes.some((id) => people.some((p) => p.id === id))) return choice
  const { lanes, known } = choice
  const added = people.filter((p) => !lanes.includes(p.id) && (known ? !known.includes(p.id) : Boolean(p.agent))).map((p) => p.id)
  if (added.length === 0) return choice
  const all = [...lanes, ...added]
  return { ...choice, lanes: all, others: choice.others && people.some((p) => !all.includes(p.id)) }
}

export function planLanes(people: Person[], choice: LaneChoice | null): LanePlan {
  const chosen = (choice?.lanes ?? []).flatMap((id) => people.find((p) => p.id === id) ?? [])
  const shown = choice?.everyone ? [...chosen, ...people.filter((p) => !chosen.includes(p))] : chosen
  // Nobody is left when all chosen agents have been taken out of EverTower.
  if (!choice || shown.length === 0) return { shown: people, rest: [], others: false }
  return { shown, rest: people.filter((p) => !shown.includes(p)), others: choice.others }
}

/** The choice to remember. Everyone in the usual order is the start again. */
function choose(people: Person[], lanes: string[], others: boolean): LaneChoice | null {
  if (lanes.length < people.length || others) return { lanes, others }
  return people.every((p, i) => p.id === lanes[i]) ? null : { lanes, others, everyone: true }
}

/** Gives a person a lane or takes it away. The first one to go turns "Others" on, so that no message disappears unnoticed. */
export function toggleLane(people: Person[], choice: LaneChoice | null, id: string): LaneChoice | null {
  const { shown, rest, others } = planLanes(people, choice)
  const had = shown.some((p) => p.id === id)
  if (had && shown.length === 1) return choice
  const ids = shown.map((p) => p.id)
  if (had) return choose(people, ids.filter((i) => i !== id), others || rest.length === 0)
  // Back before the first lane that usually comes after it.
  const usual = (i: string) => people.findIndex((p) => p.id === i)
  const next = ids.findIndex((i) => usual(i) > usual(id))
  const lanes = ids.toSpliced(next < 0 ? ids.length : next, 0, id)
  return choose(people, lanes, others && lanes.length < people.length)
}

/** Takes the lane away, and shows "Others" in any case. The last lane stays. */
export function toOthers(people: Person[], choice: LaneChoice | null, id: string): LaneChoice | null {
  const lanes = planLanes(people, choice).shown.map((p) => p.id).filter((i) => i !== id)
  return lanes.length === 0 ? choice : choose(people, lanes, true)
}

/** With a lane for everyone, "Others" would open empty, so the quiet agents go there. */
export function toggleOthers(people: Person[], choice: LaneChoice | null, quiet: string[] = []): LaneChoice | null {
  const { shown, rest, others } = planLanes(people, choice)
  const ids = shown.map((p) => p.id)
  if (others || rest.length > 0) return choose(people, ids, !others)
  const online = ids.filter((id) => !quiet.includes(id))
  return choose(people, online.length > 0 ? online : ids.slice(0, 1), true)
}

/** Who goes to "Others" when nobody is there: everyone offline, or else the one who has been silent for the longest time. */
export function quietOnes(people: Person[], offline: string[], items: Item[]): string[] {
  if (offline.length > 0) return offline
  const lastOf = (id: string) => items.findLastIndex((i) => [i.from, i.to].some((p) => p?.type === 'person' && p.personId === id))
  const quietest = people.toSorted((a, b) => lastOf(a.id) - lastOf(b.id))[0]
  return quietest ? [quietest.id] : []
}

/** A lane for everyone. Those who had one keep their order, the others follow. */
export function showEveryone(people: Person[], choice: LaneChoice | null): LaneChoice | null {
  const { shown, rest } = planLanes(people, choice)
  return choose(people, [...shown, ...rest].map((p) => p.id), false)
}

/** Moves a lane to another place among the lanes; "Others" always stays last. */
export function moveLane(people: Person[], choice: LaneChoice | null, id: string, to: number): LaneChoice | null {
  const { shown, others } = planLanes(people, choice)
  const rest = shown.map((p) => p.id).filter((i) => i !== id)
  return choose(people, rest.toSpliced(Math.max(0, to), 0, id), others)
}

/** Follows the successors up to the one of today. */
export function heirsOf(everyone: Person[]): Map<string, string> {
  const heirOf = (id: string): string => {
    const next = everyone.find((p) => p.id === id)?.former?.by
    return next === undefined ? id : heirOf(next)
  }
  return new Map(everyone.filter((p) => p.former).map((p) => [p.id, heirOf(p.id)]))
}

function laneOf(party: Party | null, { ids, others, heirs }: LaneOrder): number {
  if (party?.type !== 'person' && party?.type !== 'outside') return -1
  const own = party.type === 'person' ? ids.indexOf(heirs?.get(party.personId) ?? party.personId) : -1
  return own < 0 && others ? ids.length : own
}

const copyLanes = (copies: Item[], order: LaneOrder) => copies.map((c) => laneOf(c.to, order)).filter((lane) => lane >= 0)

/** The lanes an item covers. Without a second lane it stays in the only one. */
export function laneSpan(item: Item, order: LaneOrder): LaneSpan {
  if (item.copies) {
    const lanes = copyLanes(item.copies, order)
    return { from: Math.min(...lanes), to: Math.max(...lanes), arrow: null }
  }
  const sender = laneOf(item.from, order)
  const recipient = laneOf(item.to, order)
  if (sender < 0 || recipient < 0 || sender === recipient) {
    const only = Math.max(sender, recipient, 0)
    return { from: only, to: only, arrow: null }
  }
  return { from: Math.min(sender, recipient), to: Math.max(sender, recipient), arrow: sender < recipient ? 'right' : 'left' }
}

export const hasLane = (item: Item, order: LaneOrder): boolean => (item.copies ? copyLanes(item.copies, order).length > 0 : laneOf(item.from, order) >= 0 || laneOf(item.to, order) >= 0)
