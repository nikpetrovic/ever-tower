import { expect, it } from 'vitest'
import { checkImport } from '../../src/server/importFile.ts'
import { applyFix, EXAMPLE, hintsFor, importText, sharedTools, similarTo } from '../../src/shared/imports.ts'
import type { ImportDraft, ImportedStep, RoleContent } from '../../src/shared/imports.ts'
import { DEFAULT_ROLES } from '../../src/shared/roles.ts'

const step = (role: string, o: Partial<ImportedStep> = {}): ImportedStep => ({ role, task: 'T', when: { every: 1 }, then: 'next', ...o })
const role = (name: string, o: Partial<RoleContent> = {}): RoleContent => ({ name, description: '', instructions: 'Do it.', tools: ['Read'], ...o })
const draft = (steps: ImportedStep[], roles: RoleContent[] = []): ImportDraft => ({ name: 'W', steps, roles })
const names = (d: ImportDraft) => d.steps.map((s) => s.role)
const file = (head: string, body = '') => checkImport(`---\nname: W\n${head}\n---\n${body}`)

it('reads the example without a problem, and suggests nothing', () => {
  const { draft: d, problems, notes } = checkImport(EXAMPLE)
  expect([problems, notes]).toEqual([[], []])
  expect(names(d!)).toEqual(['market researcher', 'worker', 'reviewer'])
  expect(d!.roles[0]).toMatchObject({ name: 'market researcher', tools: ['Read', 'Grep', 'Glob', 'WebSearch', 'WebFetch', 'SendMessage', 'ListAgents', 'send_message', 'mcp__ever-tower__send_message'] })
  expect(hintsFor(d!)).toEqual([])
})
it('reads back exactly what it exports', () => {
  const d: ImportDraft = { name: 'A: "b" --- #c', steps: [step('scout: x', { task: 'One\n---\ntwo', when: { every: 3 }, then: 'you' }), step('worker'), step('own check', { when: 'daily', then: 'worker' }), step('worker', { when: 'asked' })], roles: [role('scout: x', { description: 'Finds: all', instructions: 'Note: this.\n\n## Role\n\n```\n## Role: not one\n```\nEnd', tools: null }), role('own check', { tools: [] })] }
  expect(checkImport(importText(d.name, d.steps, d.roles))).toEqual({ draft: { ...d, roles: d.roles }, problems: [], notes: [] })
})
it.each([
  ['no head', 'Just text', /begin with/],
  ['broken YAML', '---\nname: [\n---\n', /Line \d+ can’t be read/],
  ['no steps', '---\nname: W\n---\n', /no steps/],
  ['a file that is too large', 'x'.repeat(200_001), /too large/],
])('says what is wrong with %s', (_, text, problem) => { expect(checkImport(text).problems.join()).toMatch(problem) })
it('also reads a file that an AI has put into a code block', () => {
  expect(checkImport(`\`\`\`markdown\n${EXAMPLE}\`\`\`\n`)).toEqual(checkImport(EXAMPLE))
})
it('names every problem in steps and roles', () => {
  const { problems } = file('steps:\n  - role: liaison\n    task: Talk\n  - role: helper\n    when: sometimes\n    then: somewhere', '## Role: helper\nmodel: big\ntools: Read, Fly\n## Role: worker\n\nLead.\n## Role: Helper\n\nTwice.')
  expect(problems.join('\n')).toMatch(/a liaison works in a session of its own[\s\S]*Step 2 doesn’t say what is done[\s\S]*“sometimes”[\s\S]*“somewhere”/)
  for (const text of ['“model” isn’t known', 'no tool “Fly”', 'helper has no instructions', '“worker” can’t be defined', 'is there twice']) expect(problems.join('\n')).toContain(text)
})
it('says what it takes for granted, and then gives a role little', () => {
  const { draft: d, notes } = file('steps:\n  - role: helper\n    task: Look', '## Role: helper\n\nLook.')
  expect(notes).toHaveLength(2)
  expect(d!.roles[0]!.tools).not.toContain('Bash')
})
it('suggests a worker, checks after the work, and fewer rights for a researcher', () => {
  const first = draft([step('researcher'), step('reviewer')])
  expect(hintsFor(first).map((h) => h.fix.do)).toEqual(['addWorker'])
  expect(names(applyFix(first, { do: 'addWorker' }))).toEqual(['researcher', 'worker', 'reviewer'])
  const early = draft([step('tester'), step('worker'), step('writer')])
  expect(hintsFor(early).map((h) => h.fix.do)).toEqual(['checksLast'])
  const fixed = applyFix(early, { do: 'checksLast' })
  expect(names(fixed)).toEqual(['worker', 'writer', 'tester'])
  expect(hintsFor(fixed)).toEqual([])
  expect(hintsFor(draft([step('link checker'), step('worker')]))).toEqual([])
  const powerful = draft([step('worker'), step('price scout')], [role('price scout', { tools: null })])
  expect(hintsFor(applyFix(powerful, hintsFor(powerful)[0]!.fix))).toEqual([])
})
it('finds the existing role that is most alike, and says why', () => {
  const like = (name: string, description = '') => similarTo({ name, description }, DEFAULT_ROLES)
  expect(like('Reviewer')).toMatchObject({ isSameName: true, role: { name: 'reviewer' } })
  expect(like('market researcher')).toMatchObject({ isSameName: false, role: { name: 'researcher' } })
  expect(like('accessibility checker', DEFAULT_ROLES.find((r) => r.name === 'accessibility auditor')!.description)).toMatchObject({ role: { name: 'accessibility auditor' } })
  expect(like('Excel specialist', 'Makes spreadsheets with formulas and charts')).toBeNull()
  expect(like('worker')).toBeNull()
})
it('gives a merged role only the tools both have', () => {
  expect(sharedTools(['Read', 'Bash'], ['Read', 'Write'])).toEqual(['Read'])
  expect(sharedTools(null, ['Read'])).toEqual(['Read'])
  expect(sharedTools(null, null)).toBeNull()
})
