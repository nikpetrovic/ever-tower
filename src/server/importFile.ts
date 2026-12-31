import { parseDocument } from 'yaml'
import { cantHelp, CHECKS, isKnownTool } from '../shared/imports.ts'
import type { CheckedFile, ImportedStep, RoleContent } from '../shared/imports.ts'
import { cantBeStarted, canOnlyRead, isLead } from '../shared/lead.ts'
import { agentNameOf, isSameRole, ROLE_ACCESS } from '../shared/roles.ts'
import { leaderRole, leads, MOST_STEPS, MOST_TASKS_BETWEEN } from '../shared/workflows.ts'
import type { After, When } from '../shared/workflows.ts'
import { splitList } from './agentFiles.ts'

export const MOST_BYTES = 200_000
export const LONGEST_INSTRUCTIONS = 20_000
const ROLE_FIELDS = ['description', 'tools']

function whenOf(text: string): When | null {
  if (/^(?:(?:for )?every|each) task$/i.test(text)) return { every: 1 }
  const every = Number(/^every (\d+) tasks$/i.exec(text)?.[1])
  if (every >= 1 && every <= MOST_TASKS_BETWEEN) return { every }
  if (/^(?:once a day|daily|every day)$/i.test(text)) return 'daily'
  return /^(?:asked|(?:only )?when (?:i ask|asked))$/i.test(text) ? 'asked' : null
}
function thenOf(text: string): After | null {
  if (/^(?:goes to the )?next(?: step)?$/i.test(text)) return 'next'
  if (/^(?:the )?worker(?: fixes(?: .*)?)?$/i.test(text)) return 'worker'
  return /^(?:you|me|(?:ask|show) me(?: first)?|comes to me first)$/i.test(text) ? 'you' : null
}

/** The parts after "## Role:", but not such a line inside a code block. */
function roleParts(body: string): { name: string; lines: string[] }[] {
  const parts: { name: string; lines: string[] }[] = []
  let fence: string | null = null
  for (const line of body.split('\n')) {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1]
    if (mark && fence === null) fence = mark
    else if (mark && fence && mark[0] === fence[0] && mark.length >= fence.length) fence = null
    const name = fence === null ? /^##[ \t]+Role:[ \t]*(.*?)[ \t]*$/i.exec(line)?.[1] : undefined
    if (name !== undefined) parts.push({ name, lines: [] })
    else parts.at(-1)?.lines.push(line)
  }
  return parts
}

/** Reads the text of a workflow. Nothing is saved or run. */
export function checkImport(content: string): CheckedFile {
  const problems: string[] = []
  const notes: string[] = []
  const failed = (problem: string): CheckedFile => ({ draft: null, problems: [problem], notes: [] })
  if (Buffer.byteLength(content) > MOST_BYTES) return failed('The file is too large.')
  const plainText = content.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim()
  // An AI often puts the whole file into a code block.
  const text = /^(`{3,})(?:markdown|md|yaml)?[ \t]*\n([\s\S]*)\n\1$/.exec(plainText)?.[2]?.trimStart() ?? plainText
  const [, head, body = ''] = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n([\s\S]*))?$/.exec(text) ?? []
  if (head === undefined) return failed('The file has to begin with “---”, then the name and the steps, and then “---” again. The example shows how.')
  const doc = parseDocument(head)
  const [error] = doc.errors
  if (error) return failed(`Line ${(error.linePos?.[0].line ?? 1) + 1} can’t be read: ${error.message.split('\n')[0]!.replace(/ at line \d+.*$/, '')}`)
  let settings: unknown
  try {
    settings = doc.toJS({ maxAliasCount: 0 })
  } catch {
    return failed('The part at the top refers to something in itself. Please write it out.')
  }
  const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
  if (!isObject(settings)) return failed('The part at the top needs a name and steps.')
  const plain = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '')

  const name = plain(settings.name).slice(0, 60)
  if (!name) problems.push('The workflow has no name.')
  const leader = plain(settings.lead)
  const lead = isLead(leader)
  if (leader && !leads(leader)) problems.push(`“${leader}” can’t lead a workflow. Write “worker” or “research lead”, or leave the line out.`)
  const roles = roleParts(body).map(({ name: role, lines }, i): RoleContent => {
    const who = role || `Role ${i + 1}`
    const start = lines.findIndex((l) => l.trim() !== '')
    const own = start < 0 ? [] : lines.slice(start)
    const count = own.findIndex((l) => !/^[A-Za-z][\w-]*:(?:\s|$)/.test(l))
    const fields = new Map(own.slice(0, count < 0 ? own.length : count).map((l) => [l.slice(0, l.indexOf(':')).toLowerCase(), l.slice(l.indexOf(':') + 1).trim()]))
    const instructions = own.slice(fields.size).join('\n').trim()
    if (!role) problems.push(`${who} has no name.`)
    if (role.length > 40) problems.push(`The name “${role}” is too long. 40 characters are possible.`)
    if (leads(role) || cantHelp(role)) problems.push(`“${role}” can’t be defined in a workflow. Please use another name.`)
    for (const field of fields.keys()) if (!ROLE_FIELDS.includes(field)) problems.push(`${who}: “${field}” isn’t known. Only description and tools are possible. For a line of the instructions, leave an empty line before it.`)
    if (!instructions) problems.push(`${who} has no instructions.`)
    if (instructions.length > LONGEST_INSTRUCTIONS) problems.push(`The instructions of ${who} are too long.`)
    const given = fields.get('tools')
    if (!given) notes.push(`${who} has no tools in the file, so it can only read files and search the web.`)
    const tools = !given ? [...ROLE_ACCESS.web.tools] : /^(?:all|\*)$/i.test(given) ? null : /^none$/i.test(given) ? [] : splitList(given)
    for (const tool of tools ?? []) if (!isKnownTool(tool)) problems.push(`${who}: there is no tool “${tool}”.`)
    if (lead && !canOnlyRead(tools)) problems.push(cantBeStarted(who))
    return { name: role, description: (fields.get('description') ?? '').replace(/^(["'])(.*)\1$/, '$2').slice(0, 500), instructions, tools }
  })
  const twice = roles.find((r, i) => roles.findIndex((x) => agentNameOf(x.name) === agentNameOf(r.name)) !== i)
  if (twice) problems.push(`The role “${twice.name}” is there twice.`)

  const written = Array.isArray(settings.steps) ? settings.steps as unknown[] : []
  if (written.length === 0) problems.push('The workflow has no steps.')
  if (written.length > MOST_STEPS) problems.push(`A workflow can have up to ${MOST_STEPS} steps.`)
  const steps = written.slice(0, MOST_STEPS).map((s, i): ImportedStep => {
    const n = i + 1
    const step = isObject(s) ? s : {}
    const named = plain(step.role)
    const role = leads(named) ? leaderRole(lead) : named
    const task = plain(step.task)
    if (!role) problems.push(`Step ${n} doesn’t say who does it.`)
    else if (cantHelp(role)) problems.push(`Step ${n}: a ${role} works in a session of its own, so it can’t be a helper.`)
    if (!task) problems.push(`Step ${n} doesn’t say what is done.`)
    if (task.length > 1000) problems.push(`The text of step ${n} is too long.`)
    const when = step.when === undefined ? { every: 1 } : whenOf(plain(step.when))
    if (step.when === undefined) notes.push(`Step ${n} doesn’t say when, so it is done with every task.`)
    if (!when) problems.push(`Step ${n}: “${plain(step.when)}” isn’t a time EverTower knows. Write “every task”, “every 3 tasks”, “once a day” or “only when I ask”.`)
    const then = step.then === undefined ? (CHECKS.test(role) ? 'worker' : 'next') : thenOf(plain(step.then))
    if (!then) problems.push(`Step ${n}: “${plain(step.then)}” isn’t known. Write “next step”, “worker fixes” or “ask me first”.`)
    return { role: roles.find((r) => isSameRole(r.name, role))?.name ?? role, task, when: when ?? { every: 1 }, then: leads(role) ? 'next' : then ?? 'next' }
  })
  for (const r of roles) if (r.name && !steps.some((s) => s.role === r.name)) notes.push(`No step uses the role ${r.name}.`)
  return { draft: { name, ...(lead && { lead }), steps, roles }, problems, notes }
}
