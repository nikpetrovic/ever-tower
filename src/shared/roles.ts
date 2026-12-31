import type { Role } from './types.ts'

/** The first two describe what the agents of ever-admin and ever-news do. */
const FIRST_ROLES: Role[] = [
  { id: 'worker', name: 'worker', description: 'Builds the project: writes code and tests, and opens pull requests. The user talks to it directly. It leaves questions from other projects to the liaison, if there is one.' },
  { id: 'liaison', name: 'liaison', description: 'Handles all communication with other projects, so that the worker isn’t interrupted: answers their questions, reviews their plans, passes on requests and keeps the inbox. Never changes code. Never contacts the user first: questions for the user go through the worker.' },
  { id: 'researcher', name: 'researcher', description: 'Finds and checks information, and sums it up with its sources. Changes nothing in the project.' },
  { id: 'writer', name: 'writer', description: 'Writes and improves texts, such as guides, articles or documentation.' },
  { id: 'reviewer', name: 'reviewer', description: 'Checks the work of others for mistakes and risks, and suggests improvements. Doesn’t change the work itself.' },
]

/** Talks with the user about several projects, and writes tasks for their workers. */
export const COORDINATOR = 'coordinator'
const COORDINATOR_ROLE: Role = { id: COORDINATOR, name: COORDINATOR, description: 'Talks with you at any time about ideas and specifications for the projects you choose, and writes tasks for their workers. Only reads, and never builds.' }

/** Belongs to a group of connected projects, not to one of them. */
export const SHARED_LIAISON = 'shared liaison'
const SHARED_LIAISON_ROLE: Role = { id: 'shared-liaison', name: SHARED_LIAISON, description: 'Keeps connected projects in step while they change together: compares both sides, and proposes the agreement between them. Reads all of them, and never changes anything.' }
/** They need projects to work for, so they only start on the page, where these are chosen. */
/** Talks about work that others are doing, so it has to know how things stand. */
export const needsBriefing = (role: string): boolean => isSameRole(role, COORDINATOR)
export const needsProjects = (role: string): boolean => [COORDINATOR, SHARED_LIAISON].some((r) => isSameRole(r, role))

/** Takes research tasks of a project beside its worker, and leads helpers of its own. */
export const RESEARCH_LEAD = 'research lead'
const RESEARCH: Role[] = [
  { id: 'research-lead', name: RESEARCH_LEAD, description: 'Takes research tasks while the worker builds: starts helpers one after another, puts their results together, and recommends something with sources. Only reads and searches the web, and so do its helpers.' },
  { id: 'fact-checker', name: 'fact checker', description: 'Opens the sources of a text, and reports every claim they don’t support. Changes nothing.' },
]

const TESTER: Role = { id: 'tester', name: 'tester', description: 'Runs the tests and tries out what has just changed. Reports what doesn’t work, and changes nothing.' }

/** They review from time to time, and leave the fixing to the worker. */
const AUDITORS: Role[] = [
  { id: 'security-auditor', name: 'security auditor', description: 'Reviews the code from time to time for security flaws: missing access checks, unsafe input, exposed secrets and personal data, and outdated packages with known problems. Reports each finding with its risk and a suggested fix. Never changes code.' },
  { id: 'performance-auditor', name: 'performance auditor', description: 'Reviews the code from time to time for what makes it slow or expensive: slow database queries, repeated or needless work, large downloads and missing caching. Measures where possible, and reports the biggest gains first. Never changes code.' },
  { id: 'code-quality-auditor', name: 'code quality auditor', description: 'Reviews the code from time to time for what makes it hard to maintain: duplicates, unused code, unclear structure, missing error handling and outdated documentation. Reports what is worth fixing, not matters of taste. Never changes code.' },
  { id: 'test-auditor', name: 'test auditor', description: 'Reviews the tests from time to time: important behaviour without a test, tests that would not notice a mistake, and tests that fail at random. Reports the riskiest gaps first. Never changes code.' },
  { id: 'accessibility-auditor', name: 'accessibility auditor', description: 'Reviews the screens from time to time for what keeps people from using them: poor contrast, small text, missing labels, and trouble with a keyboard or screen reader. Reports each finding with the screen and a suggested fix. Never changes code.' },
]

/** Every database gets each of these once, so new ones also reach an existing list and deleted ones stay away. */
export const DEFAULT_ROLES: Role[] = [...FIRST_ROLES, COORDINATOR_ROLE, SHARED_LIAISON_ROLE, TESTER, ...AUDITORS, ...RESEARCH]

/** Lists from before EverTower noted what it had offered already contained these. */
export const FIRST_ROLE_IDS: string[] = FIRST_ROLES.map((r) => r.id)

/** EverTower knows these by name: a worker looks different, and a liaison writes the notes in the inbox. */
export const isFixed = (role: Role): boolean => role.id === 'worker' || role.id === 'liaison'

/** The agent whose instructions belong to a role: "security auditor" is "security-auditor". */
export const agentNameOf = (role: string): string => role.trim().toLowerCase().replace(/\s+/g, '-')

/** A role that comes with EverTower. Its name differs, so that it never competes with a file the user has. */
export const includedNameOf = (role: string): string => `tower-${agentNameOf(role)}`

/** What EverTower's own tool for messages is called: in pi and Copilot, and in Claude Code. */
export const MAIL_TOOLS: readonly string[] = ['send_message', 'mcp__ever-tower__send_message']
/** For messages between agents in Claude Code. A role that has them may also write to the others. */
export const TALK_TOOLS: readonly string[] = ['SendMessage', 'ListAgents']
export const canTalk = (tools: readonly string[] | null): boolean => tools === null || TALK_TOOLS.every((t) => tools.includes(t))

/** Whether it names every tool for that, so that it works wherever the role is used. */
export const writesEverywhere = (tools: readonly string[] | null): boolean => tools === null || [...TALK_TOOLS, ...MAIL_TOOLS].every((t) => tools.includes(t))
export const mayWrite = (tools: readonly string[] | null): boolean => tools === null || [...TALK_TOOLS.slice(0, 1), ...MAIL_TOOLS].some((t) => tools.includes(t))

const READ = ['Read', 'Grep', 'Glob']
const WEB = ['WebSearch', 'WebFetch']
/** What the user can allow an own role. Without tools, everything. */
export const ROLE_ACCESS = {
  read: { label: 'Read files', tools: [...READ, ...TALK_TOOLS, ...MAIL_TOOLS] },
  web: { label: 'Read files and search the web', tools: [...READ, ...WEB, ...TALK_TOOLS, ...MAIL_TOOLS] },
  write: { label: 'Read and change files, and search the web', tools: [...READ, ...WEB, 'Edit', 'Write', ...TALK_TOOLS, ...MAIL_TOOLS] },
  all: { label: 'Everything, also run commands', tools: null },
} as const
export type RoleAccess = keyof typeof ROLE_ACCESS

/** They only report, and may save their reports outside the project. */
export const isAuditor = (role: string): boolean => /\bauditor$/i.test(role.trim())

export const isSameRole = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase()
