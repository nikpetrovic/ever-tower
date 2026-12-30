import { MEN, mixed, WOMEN } from './names.ts'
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

/** Null for a photo EverTower hasn't created. Its name says who is in it. */
export const createdIsMan = (photo: string): boolean | null => {
  const kind = /^\/photos\/(man|woman)-[0-9a-f-]{36}\.(?:png|jpg|webp)$/.exec(photo)?.[1]
  return kind ? kind === 'man' : null
}

/** Null when EverTower doesn't know who is in it. */
export const isManIn = (photo: string): boolean | null =>
  createdIsMan(photo) ?? PORTRAITS.find((p) => p.photo === photo)?.isMan ?? (OTHER_MEN.includes(photo) ? true : OTHER_WOMEN.includes(photo) ? false : null)

/** A picture the user has brought. */
export const isUploaded = (photo: string): boolean => photo.startsWith('/photos/') && createdIsMan(photo) === null

/** The user wants only men in technical roles. */
const TECHNICAL = /\b(?:worker|reviewer|auditor|developer|engineer|programmer|tester)\b/i
export const fitsRole = ({ isMan }: Pick<Portrait, 'isMan'>, role: string): boolean => isMan || !TECHNICAL.test(role)

const firstNameOf = ({ name }: Pick<Person, 'name'>) => name.split(' ')[0]!
const isFree = (firstName: string, people: Pick<Person, 'name'>[]) => !people.some((p) => firstNameOf(p) === firstName)

/** First names nobody has, in the order of this installation. Every photo of EverTower has names of its own, so that no two show the same. */
export function namesFor(photo: string, isMan: boolean, people: Pick<Person, 'name'>[], seed: string): string[] {
  const names = isMan ? MEN : WOMEN
  const same = PORTRAITS.filter((p) => p.isMan === isMan)
  const place = same.findIndex((p) => p.photo === photo)
  const order = place < 0 ? mixed(names, `${seed} ${photo}`, String) : mixed(names, seed, String).filter((_, i) => i % same.length === place)
  return order.filter((n) => isFree(n, people))
}

/** Photos nobody has ever had. The user wants women as liaisons, but a successor has the gender of the one before.
 *  With the seed of an installation, their order and names are its own. Those created here come first. */
export function portraitsFor(role: string, people: Person[], used: string[], isMan: boolean | null = null, seed = '', created: string[] = []): Portrait[] {
  const wanted = isMan ?? (role.trim().toLowerCase() === 'liaison' ? false : null)
  const own = seed === '' ? PORTRAITS : mixed(PORTRAITS, seed, (p) => p.photo).map((p) => ({ ...p, firstName: namesFor(p.photo, p.isMan, people, seed)[0] ?? p.firstName }))
  const names = new Set(own.map((p) => p.firstName))
  const ours = created.flatMap((photo) => {
    const man = createdIsMan(photo)
    const firstName = man === null ? undefined : namesFor(photo, man, people, seed).find((n) => !names.has(n))
    if (man === null || !firstName) return []
    names.add(firstName)
    return [{ photo, isMan: man, firstName }]
  })
  return [...ours, ...own].filter((p) => fitsRole(p, role) && (wanted === null || p.isMan === wanted) && !used.includes(p.photo) && !people.some((x) => x.photo === p.photo) && isFree(p.firstName, people))
}

/** Like the others: "Leo W Tower" for a worker in ever-tower. */
export function suggestName({ firstName }: Pick<Portrait, 'firstName'>, role: string, project: string): string {
  const last = project.split(/[^\p{L}\p{N}]+/u).filter(Boolean).at(-1) ?? ''
  return [firstName, role.trim().slice(0, 1).toUpperCase(), last.slice(0, 1).toUpperCase() + last.slice(1)].filter(Boolean).join(' ')
}
