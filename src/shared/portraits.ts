import type { Person } from './types.ts'

/** The first name fits the person in the photo. */
export interface Portrait { photo: string; firstName: string; isMan: boolean }

const portrait = (firstName: string, isMan: boolean): Portrait => ({ firstName, isMan, photo: `/faces/${firstName.toLowerCase()}.jpg` })
export const PORTRAITS: Portrait[] = [
  ...['Leo', 'Ben', 'Tom', 'David', 'Finn', 'Hugo'].map((n) => portrait(n, true)),
  ...['Emma', 'Clara', 'Julia', 'Laura', 'Sophie', 'Anna', 'Lucy', 'Mia'].map((n) => portrait(n, false)),
]

/** The people of the settings file have photos that nobody else can choose. */
const OTHER_MEN = ['alex', 'robin', 'sam', 'max'].map((n) => `/faces/${n}.jpg`)
const OTHER_WOMEN = ['/faces/nora.jpg']

/** Null for a photo that doesn't come with EverTower. */
export const isManIn = (photo: string): boolean | null =>
  PORTRAITS.find((p) => p.photo === photo)?.isMan ?? (OTHER_MEN.includes(photo) ? true : OTHER_WOMEN.includes(photo) ? false : null)

/** The user wants only men in technical roles. */
const TECHNICAL = /\b(?:worker|reviewer|auditor|developer|engineer|programmer|tester)\b/i
export const fitsRole = ({ isMan }: Pick<Portrait, 'isMan'>, role: string): boolean => isMan || !TECHNICAL.test(role)

/** Photos nobody has ever had. The user wants women as liaisons, but a successor has the gender of the one before. */
export function portraitsFor(role: string, people: Person[], used: string[], isMan: boolean | null = null): Portrait[] {
  const wanted = isMan ?? (role.trim().toLowerCase() === 'liaison' ? false : null)
  return PORTRAITS.filter((p) => fitsRole(p, role) && (wanted === null || p.isMan === wanted)
    && !used.includes(p.photo) && !people.some((x) => x.photo === p.photo || x.name.split(' ')[0] === p.firstName))
}

/** Like the others: "Leo W Tower" for a worker in ever-tower. */
export function suggestName({ firstName }: Portrait, role: string, project: string): string {
  const last = project.split(/[^\p{L}\p{N}]+/u).filter(Boolean).at(-1) ?? ''
  return [firstName, role.trim().slice(0, 1).toUpperCase(), last.slice(0, 1).toUpperCase() + last.slice(1)].filter(Boolean).join(' ')
}
