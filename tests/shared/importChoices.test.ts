import { expect, it } from 'vitest'
import { combined, firstChoice, inFile, isDecided, mergedInto, missingRoles, outcomeOf } from '../../src/shared/importChoices.ts'
import type { Choice, Choices } from '../../src/shared/importChoices.ts'
import type { ImportDraft, RoleContent, RoleDetails } from '../../src/shared/imports.ts'
import type { Role } from '../../src/shared/types.ts'

const role = (name: string, o: Partial<RoleContent> = {}): RoleContent => ({ name, description: '', instructions: `Do ${name}.`, tools: ['Read'], ...o })
const roles: Role[] = [
  { id: 'r1', name: 'researcher', description: 'Researches', file: '/a', source: 'included' },
  { id: 'r2', name: 'price scout', description: 'Prices', file: '/b', source: 'own' },
] as Role[]
const details = (o: Partial<RoleDetails> = {}): RoleDetails => ({ ...role('price scout'), id: 'r2', print: 'p1', canChange: true, people: [], workflows: [], versions: [], ...o })
const step = (name: string) => ({ role: name, task: 'T', when: { every: 1 }, then: 'next' as const })
const draft: ImportDraft = { name: 'W', steps: ['a', 'worker', 'b'].map(step), roles: [role('a'), role('b')] }
const choice = (name: string, o: Partial<Choice> = {}): Choice => ({ action: 'create', target: null, content: role(name), details: null, into: 'new', contradictions: [], ...o })
const outcome = (a: Partial<Choice>, b: Partial<Choice> = {}) => outcomeOf(draft, { a: choice('a', a), b: choice('b', b) }, roles)
const names = (o: ReturnType<typeof outcome>) => [o.create.map((r) => r.name), o.replace.map((r) => r.id), o.steps.map((s) => s.role)]

it('suggests what exists already, and never something that changes it', () => {
  expect(firstChoice(role('market researcher'), roles)).toMatchObject({ action: 'use', target: 'r1' })
  expect(firstChoice(role('Excel maker'), roles)).toMatchObject({ action: 'create', target: null })
})
it('creates, uses, replaces and leaves out, and the steps follow', () => {
  expect(names(outcome({}, { content: role(' renamed ') }))).toEqual([['a', 'renamed'], [], ['a', 'worker', 'renamed']])
  expect(names(outcome({ action: 'use', target: 'r1' }, { action: 'leave' }))).toEqual([[], [], ['researcher', 'worker']])
  const replaced = outcome({ action: 'replace', target: 'r2', details: details() })
  expect(names(replaced)).toEqual([['b'], ['r2'], ['price scout', 'worker', 'b']])
  expect(replaced.replace[0]).toEqual({ id: 'r2', before: 'p1', description: '', instructions: 'Do a.', tools: ['Read'] })
})
it('merges into a new role, into an own one, and two of the file into one', () => {
  expect(names(outcome({ action: 'merge', target: 'r1', content: role('both') }))).toEqual([['both', 'b'], [], ['both', 'worker', 'b']])
  expect(names(outcome({ action: 'merge', target: 'r2', into: 'existing', details: details() }))).toEqual([['b'], ['r2'], ['price scout', 'worker', 'b']])
  expect(names(outcome({ action: 'merge', target: inFile('b'), content: role('both') }))).toEqual([['both'], [], ['both', 'worker', 'both']])
})
it('never replaces a role that isn’t the user’s own', () => {
  const included = details({ canChange: false })
  expect(outcome({ action: 'replace', target: 'r1', details: included }).replace).toEqual([])
  expect(isDecided('a', { a: choice('a', { action: 'replace', target: 'r1', details: included }) })).toBe(false)
  expect(isDecided('a', { a: choice('a', { action: 'merge', target: 'r1', into: 'existing', details: included }) })).toBe(false)
})
it('knows what is still to decide', () => {
  const is = (o: Partial<Choice>) => isDecided('a', { a: choice('a', o) })
  expect([is({}), is({ action: 'leave' }), is({ action: 'use', target: 'r1' }), is({ action: 'merge', target: 'r1' })]).toEqual([true, true, true, true])
  expect([is({ content: role('') }), is({ content: role('a', { instructions: ' ' }) }), is({ action: 'use' }), is({ action: 'replace', target: 'r2' }), is({ action: 'merge' })]).toEqual([false, false, false, false, false])
  const choices: Choices = { a: choice('a', { action: 'merge', target: inFile('b') }), b: choice('b', { action: 'use' }) }
  expect([mergedInto('b', choices), isDecided('b', choices), isDecided('c', choices)]).toEqual(['a', true, false])
})
it('combines two roles without giving more rights', () => {
  expect(combined(role('a', { tools: ['Read', 'Bash'], description: 'Finds. Comes with EverTower.' }), role('b', { description: 'Reads.' }))).toMatchObject({ name: 'a and b', description: 'Finds. Reads', instructions: 'Do a.\n\nDo b.', tools: ['Read'] })
})
it('names roles that nobody has', () => {
  expect(missingRoles({ ...draft, steps: [...draft.steps, step('Researcher'), step('ghost')] }, roles)).toEqual(['ghost'])
})
