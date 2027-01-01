import { isLead } from './lead.ts'
import type { TaskRequest } from './requests.ts'
import { RESEARCH_LEAD } from './roles.ts'

/** Drafts wait for the user. Only the user moves one into the queue. What is on hold waits for nobody, until the user brings it back. */
export type TaskStatus = 'draft' | 'onHold' | 'waiting' | 'working' | 'needsYou' | 'done'
export const STATUS_TEXT: Record<TaskStatus, string> = { draft: 'Draft', onHold: 'On hold', waiting: 'In the queue', working: 'In progress', needsYou: 'Needs you', done: 'Done' }

export interface TaskContent { title: string; goal: string; notIncluded: string; doneWhen: string }
export interface WrittenTask extends TaskContent {
  project: string
  /** Only for one of several tasks that belong together. */
  request?: string
  /** Titles of tasks in the same request. */
  after?: string[]
  showFirst?: boolean
  /** For the research lead, not the worker. */
  lead?: true
}

const FIELDS = { project: 'project', title: 'title', goal: 'goal', 'not included': 'notIncluded', 'done when': 'doneWhen', request: 'request', after: 'after', 'show me first': 'showFirst', who: 'who' } as const
const FIELD = /^(project|title|goal|not included|done when|request|after|show me first|who):[ \t]*(.*)$/i

/** A task as it is now. */
export interface Task extends TaskContent {
  id: string
  /** As the coordinator wrote it. The user may have to choose the right one. */
  repo: string
  status: TaskStatus
  /** Its place in the queue. */
  position: number
  at: string
  /** Who wrote it. Null for the user. */
  author: string | null
  /** Another workflow than the project's default. */
  workflow: string | null
  startedAt: string | null
  endedAt: string | null
  /** What the worker said at the end, or what it needs. */
  report: string | null
  /** The research lead does it, not the worker. */
  lead?: boolean | undefined
  /** Where EverTower has saved the report of a research lead. */
  file?: string | undefined
  /** Missing for a task on its own. */
  request?: TaskRequest
  /** The coordinator who put it on hold for the user. Missing when it was the user, or when it isn't on hold. */
  heldBy?: string
  /** On hold, and never started by the user before. It comes back as a draft. */
  wasDraft?: true
}

/** Its worker has stopped without a question, and may go on by itself. What they said last is then its report. */
export const isPaused = ({ status, report }: Pick<Task, 'status' | 'report'>): boolean => status === 'working' && report !== null
export const statusText = (task: Pick<Task, 'status' | 'report'>): string => (isPaused(task) ? 'Paused' : STATUS_TEXT[task.status])

/** How the messages begin with which EverTower gives out a task. */
export const TASK_MESSAGE = 'task-'

/** The worker and the research lead of a project each have a queue. */
export const queueKey = ({ repo, lead }: Pick<Task, 'repo' | 'lead'>): string => (lead ? `${repo} (${RESEARCH_LEAD})` : repo)

/** The worker ends its last answer with this line. Without it, nobody knows whether the task is finished. */
export const TASK_DONE = 'TASK DONE'
const DONE_LINE = /^[*_# ]*TASK DONE[*_.! ]*$/m
export const isDoneIn = (text: string): boolean => DONE_LINE.test(text.replace(/```[\s\S]*?```/g, ''))
export const withoutDone = (text: string): string => text.replace(new RegExp(DONE_LINE, 'gm'), '').trim()

/** The lines of a text without the indentation they share. */
function withoutIndent(lines: string[]): string {
  const indents = lines.filter((l) => l.trim() !== '').map((l) => /^\s*/.exec(l)![0].length)
  const shared = indents.length > 0 ? Math.min(...indents) : 0
  return lines.map((l) => l.slice(shared).trimEnd()).join('\n').trim()
}

function readBlock(lines: string[]): WrittenTask | null {
  const starts = lines.flatMap((line, at) => {
    const found = FIELD.exec(line)
    return found ? [{ at, field: FIELDS[found[1]!.toLowerCase() as keyof typeof FIELDS], first: found[2]!.trim() }] : []
  })
  const values = starts.map(({ at, field, first }, i) => {
    const rest = withoutIndent(lines.slice(at + 1, starts[i + 1]?.at))
    return [field, [/^[|>][+-]?$/.test(first) ? '' : first, rest].filter((t) => t !== '').join('\n')] as const
  })
  const { request, after, showFirst, who, ...content } = Object.fromEntries(values) as Record<string, string>
  const task: WrittenTask = { project: '', title: '', goal: '', notIncluded: '', doneWhen: '', ...content, ...(who && isLead(who) && { lead: true as const }) }
  if (!task.project || !task.title || !task.goal) return null
  return request ? { ...task, request, after: (after ?? '').split('\n').map((l) => l.replace(/^[-*]\s+/, '').trim()).filter((l) => l !== ''), showFirst: /^yes\b/i.test(showFirst ?? '') } : task
}

/** The tasks a coordinator has written in a reply, each in a code block called "task". */
export function tasksIn(text: string): WrittenTask[] {
  const lines = text.split(/\r?\n/)
  const found: WrittenTask[] = []
  for (let i = 0; i < lines.length; i++) {
    const [, fence, kind] = /^(`{3,})\s*(.*)$/.exec(lines[i]!) ?? []
    if (!fence) continue
    const end = lines.findIndex((l, at) => at > i && /^`+\s*$/.test(l) && l.trim().length >= fence.length)
    if (end < 0) break
    const task = kind!.trim().toLowerCase() === 'task' ? readBlock(lines.slice(i + 1, end)) : null
    if (task) found.push(task)
    i = end
  }
  return found
}

/** What the worker gets. */
export const taskText = ({ title, goal, notIncluded, doneWhen }: TaskContent): string =>
  [`Task: ${title}`, `Goal:\n${goal}`, notIncluded && `Not included:\n${notIncluded}`, doneWhen && `Done when:\n${doneWhen}`].filter(Boolean).join('\n\n')
