import { isLead } from './lead.ts'
import { RESEARCH_LEAD } from './roles.ts'

/** Who does what in a project, and when. The project's worker leads it, or its research lead. */

/** `every: 1` is every task. "asked" is only when the user says so. */
export type When = { every: number } | 'daily' | 'asked'
/** Where the result goes: to the next step, back to the worker to fix, or to the user first. */
export type After = 'next' | 'worker' | 'you'
export interface Step { id: string; /** Name of a role. "worker" or "research lead" is the one who leads. */ role: string; task: string; when: When; then: After; /** Stands for the instructions the user saw when saving. The server adds it. */ print?: string }
export interface Workflow { id: string; repo: string; name: string; /** Counts when the user says nothing. One for each who leads. */ isDefault: boolean; /** The research lead leads it, not the worker. */ lead?: boolean | undefined; steps: Step[] }

export const MOST_STEPS = 12
export const MOST_TASKS_BETWEEN = 50

export const WHEN_TEXT: Record<'task' | 'some' | 'daily' | 'asked', string> = { task: 'Every task', some: 'Every few tasks', daily: 'Once a day', asked: 'Only when I ask' }
export const kindOf = (when: When): keyof typeof WHEN_TEXT => (typeof when === 'string' ? when : when.every === 1 ? 'task' : 'some')
export const whenText = (when: When): string => (typeof when === 'object' && when.every > 1 ? `Every ${when.every} tasks` : WHEN_TEXT[kindOf(when)])
export const AFTER_TEXT: Record<After, string> = { next: 'Goes to the next step', worker: 'The worker fixes what is found', you: 'Comes to me first' }

export const afterText = (then: After, lead = false): string => (lead && then === 'worker' ? 'The lead corrects what is found' : AFTER_TEXT[then])

/** Has a queue and workflows, and does the steps that no helper does. */
export const leads = (role: string): boolean => role.trim().toLowerCase() === 'worker' || isLead(role)
export const leaderRole = (lead = false): string => (lead ? RESEARCH_LEAD : 'worker')
/** The same steps for the other one who can lead. */
export const stepsFor = <T extends { role: string }>(steps: T[], lead: boolean): T[] => steps.map((s) => (leads(s.role) ? { ...s, role: leaderRole(lead) } : s))

type Draft = Omit<Step, 'id' | 'print'>
const worker = (task: string): Draft => ({ role: 'worker', task, when: { every: 1 }, then: 'next' })
/** Only a start: every step can be changed or removed. */
export const TEMPLATES: { name: string; about: string; /** Only for a research lead. */ lead?: true; steps: Draft[] }[] = [
  { name: 'Study', about: 'Research beside the worker: find, check, recommend', lead: true, steps: [
    { role: 'researcher', task: 'Find the information the task needs, with sources.', when: { every: 1 }, then: 'next' },
    { role: 'fact checker', task: 'Open the sources, and name every claim they don’t support.', when: { every: 1 }, then: 'worker' },
    { role: RESEARCH_LEAD, task: 'Put the results together, and recommend something.', when: { every: 1 }, then: 'next' },
  ] },
  { name: 'Software', about: 'Build, test and review', steps: [
    worker('Do the task.'),
    { role: 'tester', task: 'Run the tests, and try out what has changed.', when: { every: 1 }, then: 'worker' },
    { role: 'reviewer', task: 'Review the change.', when: { every: 1 }, then: 'worker' },
    { role: 'security auditor', task: 'Look for security flaws in what has changed since the last time.', when: 'daily', then: 'you' },
  ] },
  { name: 'Research and report', about: 'Gather, write and check the facts', steps: [
    { role: 'researcher', task: 'Find the information the task needs, with sources.', when: { every: 1 }, then: 'next' },
    { role: 'writer', task: 'Write the report from it, as a file in the project.', when: { every: 1 }, then: 'next' },
    { role: 'reviewer', task: 'Check the facts in the report against the sources.', when: { every: 1 }, then: 'worker' },
  ] },
  { name: 'Data to document', about: 'Gather, then make a page, spreadsheet or PDF', steps: [
    { role: 'researcher', task: 'Find the data the task needs, with sources.', when: { every: 1 }, then: 'next' },
    worker('Make the web page, spreadsheet or PDF from it.'),
  ] },
]
