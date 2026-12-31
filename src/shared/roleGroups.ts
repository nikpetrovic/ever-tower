import { DEFAULT_ROLES } from './roles.ts'
import type { Role } from './types.ts'

export type RoleIcon = 'helmet' | 'talk' | 'magnifier' | 'pen' | 'clipboard' | 'shield' | 'gauge' | 'code' | 'flask' | 'person' | 'palette' | 'compass' | 'database' | 'chart' | 'briefcase' | 'play' | 'list' | 'link' | 'telescope' | 'seal'

/** The first match counts, so what is more special comes first. */
const ICONS: [RegExp, RoleIcon][] = [
  [/shared liaison/, 'link'], [/research lead/, 'telescope'], [/fact.?check/, 'seal'], [/coordinat/, 'list'], [/\btester\b/, 'play'], [/secur|privacy/, 'shield'], [/perform|speed|optimi[sz]/, 'gauge'], [/accessib|user|support/, 'person'], [/test|quality assurance|\bqa\b/, 'flask'],
  [/code/, 'code'], [/liaison|contact|communicat/, 'talk'], [/research|investigat|analy|scout/, 'magnifier'], [/writ|edit|author|document|translat/, 'pen'],
  [/design|artist|illustrat/, 'palette'], [/architect|plan/, 'compass'], [/data/, 'database'], [/market|financ|stock|sales/, 'chart'],
  [/review|audit|check/, 'clipboard'], [/develop|program|engineer/, 'code'], [/worker|build/, 'helmet'],
]
export const iconOf = (role: string): RoleIcon => ICONS.find(([words]) => words.test(role.toLowerCase()))?.[1] ?? 'briefcase'

export const ROLE_GROUPS = ['Build and coordinate', 'Research and write', 'Review and check', 'Your own roles'] as const
export type RoleGroup = (typeof ROLE_GROUPS)[number]

export function groupOf({ id, name }: Pick<Role, 'id' | 'name'>): RoleGroup {
  if (!DEFAULT_ROLES.some((r) => r.id === id)) return 'Your own roles'
  if (/auditor|reviewer|tester|checker/.test(name.toLowerCase())) return 'Review and check'
  return /worker|liaison|coordinator/.test(name.toLowerCase()) ? 'Build and coordinate' : 'Research and write'
}

/** Every word has to be somewhere in the name, the description or the names of the people. */
export function matches({ name, description }: Pick<Role, 'name' | 'description'>, people: string[], search: string): boolean {
  const text = [name, description, ...people].join(' ').toLowerCase()
  return search.toLowerCase().split(/\s+/).every((word) => text.includes(word))
}
