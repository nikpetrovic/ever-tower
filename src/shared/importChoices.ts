import { cantHelp, sharedTools, similarTo } from './imports.ts'
import type { ImportDraft, ImportedStep, RoleContent, RoleDetails } from './imports.ts'
import { agentNameOf, isSameRole } from './roles.ts'
import type { Role } from './types.ts'
import { leads } from './workflows.ts'

export type Action = 'create' | 'use' | 'replace' | 'merge' | 'leave'
export const ACTION_TEXT: Record<Action, string> = { create: 'Create new', use: 'Use an existing role', replace: 'Replace one of my roles', merge: 'Merge with another role', leave: 'Leave out' }
/** Another role of the same file, instead of the id of an existing one. */
const IN_FILE = 'file:'
export const inFile = (name: string): string => `${IN_FILE}${name}`
export const fileRoleOf = (target: string | null): string | null => (target?.startsWith(IN_FILE) ? target.slice(IN_FILE.length) : null)

export interface Choice {
  action: Action
  /** The existing role it is about: an id, or a role of the file. */
  target: string | null
  /** What is saved. */
  content: RoleContent
  /** The target as it is now. */
  details: RoleDetails | null
  /** Where a merged role is saved. */
  into: 'new' | 'existing'
  contradictions: string[]
  /** The role in the file that this was decided for. */
  basis?: string
}
export type Choices = Record<string, Choice>

export const canBeUsed = (roles: Role[]): Role[] => roles.filter((r) => !leads(r.name) && !cantHelp(r.name) && r.file)
export const canBeReplaced = (roles: Role[]): Role[] => canBeUsed(roles).filter((r) => r.source === 'own')
/** Only a suggestion. Nothing the user has is changed by it. */
export function firstChoice(content: RoleContent, roles: Role[]): Choice {
  const similar = similarTo(content, canBeUsed(roles))
  return { action: similar ? 'use' : 'create', target: similar?.role.id ?? null, content, details: null, into: 'new', contradictions: [] }
}
/** The merged role is the user's own, even when one of the two comes with EverTower. */
const ownWords = (text: string) => text.replace(/\s*Comes with EverTower\.?/g, '').trim().replace(/\.$/, '')
/** Both texts below each other, to begin with. */
export const combined = (a: RoleContent, b: RoleContent): RoleContent => ({
  name: `${a.name} and ${b.name}`.slice(0, 40).trim(), description: [a.description, b.description].map(ownWords).filter(Boolean).join('. ').slice(0, 500),
  instructions: `${a.instructions}\n\n${b.instructions}`, tools: sharedTools(a.tools, b.tools),
})

/** The role another one of the file is merged into. */
export const mergedInto = (name: string, choices: Choices): string | null => Object.keys(choices).find((other) => choices[other]!.action === 'merge' && fileRoleOf(choices[other]!.target) === name) ?? null
const replaces = ({ action, into, details }: Choice): boolean => details !== null && details.canChange && (action === 'replace' || (action === 'merge' && into === 'existing'))
const isWritten = ({ name, instructions }: RoleContent) => name.trim() !== '' && instructions.trim() !== ''
/** Whether it is clear what happens to a role. */
export function isDecided(name: string, choices: Choices): boolean {
  const c = choices[name]
  if (!c) return false
  if (mergedInto(name, choices)) return true
  switch (c.action) {
    case 'leave': return true
    case 'use': return c.target !== null
    case 'create': return isWritten(c.content)
    case 'replace': return replaces(c) && isWritten(c.content)
    case 'merge': return c.target !== null && isWritten(c.content) && (c.into === 'new' || replaces(c))
  }
}

export interface Outcome { create: RoleContent[]; replace: (Omit<RoleContent, 'name'> & { id: string; before: string })[]; steps: ImportedStep[] }
/** What is saved, and the steps with the roles they then have. */
export function outcomeOf(draft: ImportDraft, choices: Choices, roles: Role[]): Outcome {
  const active = draft.roles.filter((r) => !mergedInto(r.name, choices)).map((r) => choices[r.name]!)
  const nameOf = (name: string): string | null => {
    const c = choices[mergedInto(name, choices) ?? name]
    // A role that isn't in the file has to exist already, maybe written a little differently.
    if (!c) return roles.find((r) => isSameRole(r.name, name) || agentNameOf(r.name) === agentNameOf(name))?.name ?? name
    if (c.action === 'leave') return null
    if (c.action === 'use') return roles.find((r) => r.id === c.target)?.name ?? null
    return replaces(c) ? c.details!.name : c.content.name.trim()
  }
  return {
    create: active.filter((c) => (c.action === 'create' || c.action === 'merge') && !replaces(c)).map(({ content }) => ({ ...content, name: content.name.trim() })),
    replace: active.filter(replaces).map(({ content: { name: _, ...content }, details }) => ({ ...content, id: details!.id, before: details!.print })),
    steps: draft.steps.flatMap((s) => { const role = nameOf(s.role); return role === null ? [] : [{ ...s, role }] }),
  }
}
/** Roles that steps name, but that are neither in the file nor here. */
export const missingRoles = ({ steps, roles: own }: ImportDraft, roles: Role[]): string[] => [...new Set(steps.map((s) => s.role))]
  .filter((name) => name && !leads(name) && !own.some((r) => r.name === name) && !roles.some((r) => agentNameOf(r.name) === agentNameOf(name)))
