import { queueKey } from './tasks.ts'
import type { Task } from './tasks.ts'

/** What a task has to do with the others of the same request. */
export interface TaskRequest {
  id: string
  name: string
  /** The tasks that have to be done before. */
  after: string[]
  /** Named by the coordinator, but not found. */
  missing: string[]
  /** The user looks at the result before the tasks after it start. */
  showFirst: boolean
  /** What the user said about the result. Empty when they only agreed, null when they haven't yet. */
  decision: string | null
  /** The questions and answers about the result that the user saw when deciding. Only these go to the next worker. */
  talk?: string[]
}
export interface RequestView { id: string; name: string; tasks: Task[] }

/** What can go on hold. A worker who already has a task keeps it. */
export const canRest = ({ status }: Task): boolean => status === 'draft' || status === 'waiting'
export const onHold = (t: Task, heldBy?: string): Task => ({ ...t, status: 'onHold', ...(heldBy && { heldBy }), ...(t.status === 'draft' && { wasDraft: true }) })
/** Back to where it was. Only the button for starting ever puts a draft into the queue. */
export const broughtBack = (t: Task): Task => ({ ...t, status: t.wasDraft ? 'draft' : 'waiting' })
export const backLabel = (held: Task[]): string => (!held.every((t) => t.wasDraft) ? 'Put back into the queue' : held.length === 1 ? 'Bring back as a draft' : 'Bring back as drafts')

const needs = (t: Task, id: string): boolean => t.request?.after.includes(id) ?? false
export const isNeeded = (task: Task, all: Task[]): boolean => all.some((t) => needs(t, task.id))

/** The tasks that come right after this one, and are neither done nor on hold. */
export const nextAfter = (task: Task, all: Task[]): Task[] => all.filter((t) => t.status !== 'done' && t.status !== 'onHold' && needs(t, task.id))

/** Whether tasks wait for what the user says about this result. */
export const needsDecision = (task: Task, all: Task[]): boolean =>
  task.status === 'done' && task.request?.showFirst === true && task.request.decision === null && nextAfter(task, all).length > 0

export interface Block { text: string; /** The task before, when it still exists. */ before: Task | null; isDecision: boolean }
/** What keeps a task from starting, whoever is free. Null when nothing before it is open. */
export function blockOf(task: Task, all: Task[]): Block | null {
  for (const id of task.request?.after ?? []) {
    const before = all.find((t) => t.id === id)
    if (!before) return { text: `“${task.title}” needs a task that no longer exists.`, before: null, isDecision: false }
    if (before.status !== 'done') return { text: `“${task.title}” waits for “${before.title}” in ${before.repo}.`, before, isDecision: false }
    if (before.request?.showFirst && before.request.decision === null) return { text: `“${task.title}” waits for your decision about “${before.title}”.`, before, isDecision: true }
  }
  return null
}
export const waitsFor = (task: Task, all: Task[]): string | null => blockOf(task, all)?.text ?? null

/** Every task after those it needs. Null when some need each other in a circle. */
export function inOrder(tasks: Task[]): Task[] | null {
  const own = new Set(tasks.map((t) => t.id))
  const next = (sorted: Task[], open: Task[]): Task[] | null => {
    if (open.length === 0) return sorted
    const known = new Set(sorted.map((t) => t.id))
    const free = open.find((t) => t.request!.after.every((id) => known.has(id) || !own.has(id)))
    return free ? next([...sorted, free], open.filter((t) => t !== free)) : null
  }
  return next([], tasks)
}

export function requestsIn(tasks: Task[]): RequestView[] {
  const ids = [...new Set(tasks.flatMap((t) => (t.request ? [t.request.id] : [])))]
  return ids.map((id) => {
    const own = tasks.filter((t) => t.request?.id === id).toSorted((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id, 'en', { numeric: true }))
    return { id, name: own[0]!.request!.name, tasks: inOrder(own) ?? own }
  })
}

/** Why a request can't be started. Null when it can. */
export function requestProblem({ tasks }: RequestView, projects: string[], /** The queues that belong to someone. */ withWorker: string[]): string | null {
  for (const t of tasks) {
    if (!projects.includes(t.repo)) return `EverTower knows no project called “${t.repo}”. Edit “${t.title}” and choose one.`
    if (!withWorker.includes(queueKey(t))) return t.lead ? `${t.repo} has no research lead at the moment. Employ one first, or give “${t.title}” to the worker.` : `${t.repo} has no worker yet. Add one first.`
    const { missing, after } = t.request!
    if (missing.length > 0) return `“${t.title}” should come after “${missing[0]}”, which isn’t in this request. Ask for a new version of it.`
    if (after.some((id) => !tasks.some((x) => x.id === id))) return `“${t.title}” needs a task that no longer exists.`
  }
  return inOrder(tasks) ? null : 'Some of these tasks wait for each other in a circle. Ask for a new version of the request.'
}
