import type { Person } from './types.ts'

/** The first name fits the person in the photo. */
export interface Portrait { photo: string; firstName: string; isMan: boolean }

const portrait = (firstName: string, isMan: boolean): Portrait => ({ firstName, isMan, photo: `/faces/${firstName.toLowerCase()}.jpg` })
export const PORTRAITS: Portrait[] = [
  ...['Leo', 'Ben', 'Tom', 'David', 'Finn', 'Hugo'].map((n) => portrait(n, true)),
  ...['Emma', 'Clara', 'Julia', 'Laura'].map((n) => portrait(n, false)),
]

export const ROLES = ['worker', 'liaison', 'researcher', 'writer', 'reviewer']

/** The user wants only men as workers. */
export const fitsRole = ({ isMan }: Portrait, role: string): boolean => isMan || role.trim().toLowerCase() !== 'worker'

/** Photos nobody has yet, or all of them when none is left. */
export function portraitsFor(role: string, people: Person[]): Portrait[] {
  const fitting = PORTRAITS.filter((p) => fitsRole(p, role))
  const free = fitting.filter((p) => !people.some((x) => x.photo === p.photo || x.name.split(' ')[0] === p.firstName))
  return free.length > 0 ? free : fitting
}

/** Like the others: "Leo W Tower" for a worker in ever-tower. */
export function suggestName({ firstName }: Portrait, role: string, project: string): string {
  const last = project.split(/[^\p{L}\p{N}]+/u).filter(Boolean).at(-1) ?? ''
  return [firstName, role.trim().slice(0, 1).toUpperCase(), last.slice(0, 1).toUpperCase() + last.slice(1)].filter(Boolean).join(' ')
}
