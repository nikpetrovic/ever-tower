import { queueKey, TASK_MESSAGE } from './tasks.ts'
import type { Task } from './tasks.ts'
import type { Item } from './types.ts'

const isFrom = (i: Item, personId: string) => i.kind === 'closing' && i.from.type === 'person' && i.from.personId === personId
const byTime = (a: Item, b: Item) => a.at.localeCompare(b.at)

/** The worker's answer that ended a task. Questions about the result refer to it. */
export const resultOf = (task: Task, items: Item[], personId: string): Item | undefined =>
  items.filter((i) => isFrom(i, personId) && task.endedAt !== null && i.at <= task.endedAt).toSorted(byTime).at(-1)

/** What the user asked about a result, and what its worker answered in the same conversation, until that worker gets another task. Nothing else they wrote to each other counts. */
export function talkAbout(task: Task, tasks: Task[], items: Item[], personId: string): Item[] {
  const ended = task.endedAt
  if (ended === null) return []
  const result = resultOf(task, items, personId)
  const end = tasks.flatMap((t) => (t.id !== task.id && queueKey(t) === queueKey(task) && t.startedAt !== null && t.startedAt > ended ? [t.startedAt] : [])).toSorted()[0]
  const between = items.filter((i) => i.at > ended && (end === undefined || i.at <= end)).toSorted(byTime)
  return between.reduce<Item[]>((talk, i) => {
    if (isFrom(i, personId)) {
      // A question goes to the session that wrote the result. What the user types in the terminal there is about something else.
      const isAnswer = i.to?.type === 'you' && i.typedAt === undefined && (!result || i.sessionId === result.sessionId) && talk.some((q) => q.outgoing && q.chat === i.chat)
      return isAnswer ? [...talk, i] : talk
    }
    const isToWorker = i.outgoing && !i.outgoing.audience && i.to?.type === 'person' && i.to.personId === personId && !i.id.startsWith(TASK_MESSAGE)
    const about = i.outgoing?.answers ?? null
    // Without the answer that holds the result, a question can't be linked to it.
    const isAbout = about === null ? !result : about === result?.id || talk.some((x) => x.id === about)
    return isToWorker && isAbout ? [...talk, i] : talk
  }, [])
}
