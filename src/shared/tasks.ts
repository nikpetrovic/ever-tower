/** Drafts wait for the user. Only the user moves one into the queue. */
export type TaskStatus = 'draft' | 'waiting' | 'working' | 'needsYou' | 'done'

export interface TaskContent { title: string; goal: string; notIncluded: string; doneWhen: string }
export interface WrittenTask extends TaskContent { project: string }

const FIELDS = { project: 'project', title: 'title', goal: 'goal', 'not included': 'notIncluded', 'done when': 'doneWhen' } as const
const FIELD = /^(project|title|goal|not included|done when):[ \t]*(.*)$/i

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
}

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
  const task: WrittenTask = { project: '', title: '', goal: '', notIncluded: '', doneWhen: '', ...Object.fromEntries(values) }
  return task.project && task.title && task.goal ? task : null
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
