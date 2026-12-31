import { agentNameOf, isFixed, isSameRole, MAIL_TOOLS, needsProjects, RESEARCH_LEAD, ROLE_ACCESS } from './roles.ts'
import type { Tool } from './tools.ts'
import type { Role } from './types.ts'
import { leaderRole, leads, MOST_STEPS } from './workflows.ts'
import type { After, Step, When } from './workflows.ts'

/** What makes a role. Without tools, it may use all. */
export interface RoleContent { name: string; description: string; instructions: string; tools: string[] | null }
export type ImportedStep = Omit<Step, 'id' | 'print'>
export interface ImportDraft { name: string; /** The research lead leads it. */ lead?: true; steps: ImportedStep[]; roles: RoleContent[] }
/** `problems` have to be fixed in the file. `notes` say what EverTower took for granted. */
export interface CheckedFile { draft: ImportDraft | null; problems: string[]; notes: string[] }
/** A file in the folder for workflows. */
export interface FoundFile { file: string; hash: string; name: string | null; problem: string | null; /** "changed" since its workflow was saved. */ state: 'new' | 'used' | 'changed'; /** The one that was made from it. */ workflow: string | null }
export interface ImportState { dir: string; files: FoundFile[]; /** Why the folder can't be used. */ problem: string | null; /** Who would write suggestions. */ ai: Tool | null }

/** An own or included role with everything in it. */
export interface RoleDetails extends RoleContent { id: string; print: string; /** Only the user's own. */ canChange: boolean; people: string[]; workflows: string[]; versions: (RoleContent & { id: number; at: string })[] }
export interface Merged { instructions: string; contradictions: string[]; by: Tool | null }

export const KNOWN_TOOLS = ['Read', 'Grep', 'Glob', 'WebSearch', 'WebFetch', 'Edit', 'Write', 'Bash', 'SendMessage', 'ListAgents'] as const
/** Also possible in a file, but too special for a checkbox. */
const OTHER_TOOLS = ['NotebookEdit', 'Agent', 'Skill', 'TodoWrite', 'ToolSearch', 'LSP', 'Monitor']
export const isKnownTool = (tool: string): boolean => {
  const name = tool.replace(/\(.*\)$/s, '')
  return ([...KNOWN_TOOLS, ...OTHER_TOOLS, ...MAIL_TOOLS] as string[]).includes(name) || /^mcp__[\w-]+$/.test(name)
}
export const canChangeFiles = (tools: string[] | null): boolean => tools === null || tools.some((t) => /^(?:Edit|Write|NotebookEdit|Bash)\b/.test(t))

export const cantHelp = (role: string): boolean => isSameRole(role, 'liaison') || needsProjects(role)

export type Fix = { do: 'addWorker' } | { do: 'checksLast' } | { do: 'onlyRead'; role: string }
export interface Hint { text: string; button: string; fix: Fix }
/** Not every "checker": it may well look at something else than the work of others. */
export const CHECKS = /review|audit|\btest|proof/i
const FINDS = /research|scout|analy[sz]|investigat/i
const checks = ({ role }: Pick<ImportedStep, 'role'>) => CHECKS.test(role)
const makes = ({ role }: Pick<ImportedStep, 'role'>) => !CHECKS.test(role) && !FINDS.test(role)

/** What would probably make it better. The user decides. */
export function hintsFor({ steps, roles, lead }: ImportDraft): Hint[] {
  const hints: Hint[] = []
  if (!steps.some((s) => leads(s.role)) && steps.length < MOST_STEPS) hints.push({ text: lead ? 'No step is done by the research lead, so nobody puts the results together.' : 'No step is done by the worker. The worker leads every workflow, but does no work of its own here.', button: `Add a step for the ${lead ? 'lead' : 'worker'}`, fix: { do: 'addWorker' } })
  const lastMaking = steps.findLastIndex(makes)
  const early = steps.findIndex((s, i) => checks(s) && i < steps.findIndex(makes))
  if (early >= 0) hints.push({ text: `The ${steps[early]!.role} comes before the work is done, so there is nothing to check yet.`, button: `Move after step ${lastMaking + 1}`, fix: { do: 'checksLast' } })
  for (const r of roles.filter((x) => FINDS.test(x.name) && canChangeFiles(x.tools))) {
    hints.push({ text: `The ${r.name} finds things out, but may also ${r.tools === null ? 'use every tool' : 'change files or run commands'}.`, button: 'Only read and search the web', fix: { do: 'onlyRead', role: r.name } })
  }
  return hints
}
export function applyFix(draft: ImportDraft, fix: Fix): ImportDraft {
  switch (fix.do) {
    case 'addWorker': {
      const firstCheck = draft.steps.findIndex(checks)
      const at = firstCheck < 0 ? draft.steps.length : firstCheck
      return { ...draft, steps: draft.steps.toSpliced(at, 0, { role: leaderRole(draft.lead), task: draft.lead ? 'Put the results together, and recommend something.' : 'Do the task.', when: { every: 1 }, then: 'next' }) }
    }
    case 'checksLast': {
      const first = draft.steps.findIndex(makes)
      const early = draft.steps.filter((s, i) => i < first && checks(s))
      const rest = draft.steps.filter((s) => !early.includes(s))
      return { ...draft, steps: rest.toSpliced(rest.findLastIndex(makes) + 1, 0, ...early) }
    }
    case 'onlyRead': return { ...draft, roles: draft.roles.map((r) => (r.name === fix.role ? { ...r, tools: [...ROLE_ACCESS.web.tools] } : r)) }
  }
}

/** Words that many names have, and that say nothing about the work. */
const EMPTY_WORDS = new Set(['agent', 'expert', 'specialist', 'manager', 'helper', 'assistant', 'senior', 'junior', 'lead', 'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'what', 'never', 'project', 'file'])
/** "auditing", "auditor" and "audits" count as the same. */
const stems = (text: string): Set<string> => new Set((text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter((w) => !EMPTY_WORDS.has(w)).map((w) => w.replace(/(?:ing|ers?|ors?|es|s)$/, '').slice(0, 7)))
const shared = (a: Set<string>, b: Set<string>) => [...a].filter((w) => b.has(w)).length
const ENOUGH_IN_COMMON = 0.4

export interface Similar { role: Role; isSameName: boolean; why: string }
/** The existing role that is most like this one. */
export function similarTo({ name, description }: Pick<RoleContent, 'name' | 'description'>, roles: Role[]): Similar | null {
  const possible = roles.filter((r) => !leads(r.name) && !cantHelp(r.name))
  const same = possible.find((r) => agentNameOf(r.name) === agentNameOf(name))
  if (same) return { role: same, isSameName: true, why: 'It has the same name.' }
  const [names, words] = [stems(name), stems(description)]
  const best = possible.map((role) => {
    const [otherNames, others] = [stems(role.name), stems(role.description)]
    return { role, inName: shared(names, otherNames), inText: shared(words, others) / Math.max(1, Math.min(words.size, others.size)) }
  }).toSorted((a, b) => b.inName - a.inName || b.inText - a.inText)[0]
  if (!best) return null
  if (best.inName > 0) return { role: best.role, isSameName: false, why: `Both names say that they do the work of a ${best.role.name}.` }
  return best.inText >= ENOUGH_IN_COMMON && words.size > 3 ? { role: best.role, isSameName: false, why: 'Their descriptions are much alike.' } : null
}

/** Those both have. A tool that only one of them has is for the user to add. */
export function sharedTools(a: string[] | null, b: string[] | null): string[] | null {
  if (a === null) return b
  return b === null ? a : a.filter((t) => b.includes(t))
}

const WHEN_WORDS = (when: When) => (when === 'daily' ? 'once a day' : when === 'asked' ? 'only when I ask' : when.every === 1 ? 'every task' : `every ${when.every} tasks`)
const THEN_WORDS: Record<After, string> = { next: 'next step', worker: 'worker fixes', you: 'ask me first' }
/** Nothing in a text that comes from a person can end the settings, or be read as something else. */
const quoted = (text: string) => JSON.stringify(text)
/** The same form that can be imported. */
export function importText(name: string, steps: ImportedStep[], roles: RoleContent[], lead = false): string {
  return `${[
    '---', `name: ${quoted(name)}`, ...(lead ? [`lead: ${RESEARCH_LEAD}`] : []), 'steps:',
    ...steps.flatMap((s) => [`  - role: ${quoted(s.role)}`, `    task: ${quoted(s.task)}`, `    when: ${WHEN_WORDS(s.when)}`, ...(leads(s.role) ? [] : [`    then: ${THEN_WORDS[s.then]}`])]),
    '---',
    ...roles.flatMap((r) => ['', `## Role: ${r.name}`, `description: ${r.description.replace(/\s+/g, ' ')}`, `tools: ${r.tools === null ? 'all' : r.tools.join(', ') || 'none'}`, '', r.instructions]),
  ].join('\n')}\n`
}
export const EXAMPLE = importText('Weekly market report', [
  { role: 'market researcher', task: 'Find this week’s prices, with sources.', when: { every: 1 }, then: 'next' },
  { role: 'worker', task: 'Make the Excel sheet and the PDF from it.', when: { every: 1 }, then: 'next' },
  { role: 'reviewer', task: 'Check the numbers against the sources.', when: { every: 1 }, then: 'worker' },
], [{ name: 'market researcher', description: 'Finds market prices, with sources', tools: [...ROLE_ACCESS.web.tools], instructions: 'You find market prices.\n\n- Name the source and the date of every number.\n- When two sources disagree, show both.\n- Never guess a number. Say what you didn’t find.' }])
export const isProtected = (role: Role): boolean => isFixed(role) || role.source === 'included'
