import { queueKey, TASK_MESSAGE } from './tasks.ts'
import type { Task } from './tasks.ts'
import type { Item } from './types.ts'

const isFrom = (i: Item, personId: string) => i.kind === 'closing' && i.from.type === 'person' && i.from.personId === personId
const byTime = (a: Item, b: Item) => a.at.localeCompare(b.at)

/** The worker's answer that ended a task. Questions about the result refer to it. */
export const resultOf = (task: Task, items: Item[], personId: string): Item | undefined =>
  items.filter((i) => isFrom(i, personId) && task.endedAt !== null && i.at <= task.endedAt).toSorted(byTime).at(-1)

/** What the user asked about a result before deciding, and what its worker answered. Starts with the first question, and ends with the decision or the worker's next task. */
export function talkAbout(task: Task, tasks: Task[], items: Item[], personId: string): Item[] {
  const result = resultOf(task, items, personId)
  const ended = task.endedAt
  if (ended === null) return []
  const ends = [
    ...(task.request?.decision !== null && task.request?.decidedAt ? [task.request.decidedAt] : []),
    ...tasks.flatMap((t) => (t.id !== task.id && queueKey(t) === queueKey(task) && t.startedAt !== null && t.startedAt > ended ? [t.startedAt] : [])),
  ].toSorted()
  const own = items.filter((i) => i.at > ended && (ends.length === 0 || i.at <= ends[0]!) && (isFrom(i, personId)
    || (i.outgoing && !i.outgoing.audience && i.to?.type === 'person' && i.to.personId === personId && !i.id.startsWith(TASK_MESSAGE)))).toSorted(byTime)
  // Without the answer itself, any message counts.
  const first = own.findIndex((i) => i.outgoing && (!result || i.outgoing.answers === result.id))
  return first < 0 ? [] : own.slice(first)
}
