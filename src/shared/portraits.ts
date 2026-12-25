import type { Person } from './types.ts'

/** The first name fits the person in the photo. */
export interface Portrait { photo: string; firstName: string; isMan: boolean }

const portrait = (firstName: string, isMan: boolean): Portrait => ({ firstName, isMan, photo: `/faces/${firstName.toLowerCase()}.jpg` })
export const PORTRAITS: Portrait[] = [
  ...['Leo', 'Ben', 'Tom', 'David', 'Finn', 'Hugo'].map((n) => portrait(n, true)),
  ...['Emma', 'Clara', 'Julia', 'Laura', 'Sophie', 'Anna', 'Lucy', 'Mia'].map((n) => portrait(n, false)),
]

/** The user wants only men in technical roles. */
const TECHNICAL = /\b(?:worker|reviewer|auditor|developer|engineer|programmer|tester)\b/i
export const fitsRole = ({ isMan }: Portrait, role: string): boolean => isMan || !TECHNICAL.test(role)

/** Photos nobody has yet, or all of them when none is left. The user wants women as liaisons. */
export function portraitsFor(role: string, people: Person[]): Portrait[] {
  const isLiaison = role.trim().toLowerCase() === 'liaison'
  const fitting = PORTRAITS.filter((p) => fitsRole(p, role) && !(isLiaison && p.isMan))
  const free = fitting.filter((p) => !people.some((x) => x.photo === p.photo || x.name.split(' ')[0] === p.firstName))
  return free.length > 0 ? free : fitting
}

/** Like the others: "Leo W Tower" for a worker in ever-tower. */
export function suggestName({ firstName }: Portrait, role: string, project: string): string {
  const last = project.split(/[^\p{L}\p{N}]+/u).filter(Boolean).at(-1) ?? ''
  return [firstName, role.trim().slice(0, 1).toUpperCase(), last.slice(0, 1).toUpperCase() + last.slice(1)].filter(Boolean).join(' ')
}
