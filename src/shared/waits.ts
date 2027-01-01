import type { HoldUp } from './holdUps.ts'
import { isLead } from './lead.ts'
import { blockOf } from './requests.ts'
import { queueKey } from './tasks.ts'
import type { Task } from './tasks.ts'
import type { Item, Party, Person, PersonState } from './types.ts'
import { agoText, sinceWhen, talksWithOutside, withoutAnswer } from './waiting.ts'
import { leads } from './workflows.ts'

/** What the progress depends on: a place on the Tasks page, or a message. */
export type WaitTarget = { project: string; task?: string } | { item: string }
export interface Wait { /** Null when a project has nobody for its queue. */ person: Person | null; project: string; /** Nothing goes on without the user. */ isForUser: boolean; text: string; button: string; target: WaitTarget }

interface Sources { tasks: Task[]; holdUps: Record<string, HoldUp>; people: Person[]; states: PersonState[]; items: Item[]; now: number }

const questionsText = (n: number) => `Has ${n === 1 ? 'a question' : `${n} questions`} for you.`

/** Why the queue of `next` stands still. Null when its agent is simply at work. */
function ofQueue(next: Task, { kind, text, questions = [], cause }: HoldUp, tasks: Task[]): Omit<Wait, 'person' | 'project'> | null {
  if (kind === 'task' || kind === 'busy') return null
  if (kind === 'before' || kind === 'decision') {
    const before = blockOf(next, tasks)?.before
    const rest = cause ? ` ${cause.text}` : before?.status === 'working' ? ' It is in progress now.' : ''
    const at = cause ?? { repo: before?.repo ?? next.repo, task: before?.id ?? next.id }
    return { isForUser: kind === 'decision' || cause !== undefined, text: text + rest, button: kind === 'decision' ? 'Decide' : at.task ? 'Go to the task' : 'Go to the project', target: { project: at.repo, ...(at.task && { task: at.task }) } }
  }
  const isAsking = kind === 'asking'
  return { isForUser: true, text: `${isAsking ? questionsText(questions.length) : text} “${next.title}” starts after that.`, button: isAsking ? 'Answer' : 'See what to do', target: { project: next.repo } }
}

/** Every agent who can't go on, and what it depends on. First those who wait for the user. */
export function waitsOf({ tasks, holdUps, people, states, items, now }: Sources): Wait[] {
  const team = people.filter((p) => !p.former && !p.candidate)
  const doerOf = (t: Task) => team.find((p) => leads(p.role) && p.repo === t.repo && isLead(p.role) === Boolean(t.lead)) ?? null
  const nameOf = (party: Party) => (party.type === 'outside' ? party.name : people.find((p) => party.type === 'person' && p.id === party.personId)?.name ?? 'someone')

  const stuck = tasks.filter((t) => t.status === 'needsYou').map((t): Wait => ({ person: doerOf(t), project: t.repo, isForUser: true, text: `Needs you to go on with “${t.title}”.`, button: 'Go to the task', target: { project: t.repo, task: t.id } }))
  const queues = Object.entries(holdUps).flatMap(([key, holdUp]): Wait[] => {
    const next = tasks.find((t) => t.status === 'waiting' && queueKey(t) === key)
    const wait = next && ofQueue(next, holdUp, tasks)
    return wait ? [{ person: doerOf(next), project: next.repo, ...wait }] : []
  })
  // An agent at work may still go on. One that has stopped after asking probably can't.
  const unanswered = tasks.filter((t) => t.status === 'working').flatMap((t): Wait[] => {
    const person = doerOf(t)
    if (!person || states.find((s) => s.personId === person.id)?.status === 'working') return []
    return withoutAnswer(talksWithOutside(t.repo, people, items, sinceWhen([t], now))).filter((talk) => talk.direction === 'out' && talk.inside.id === person.id)
      .map(({ item, outside }) => ({ person, project: t.repo, isForUser: false, text: `Asked ${nameOf(outside)} ${agoText(item.at, now)}, no answer yet.`, button: 'Show the message', target: { item: item.id } }))
  })
  const named = new Set([...stuck, ...queues].filter((w) => w.isForUser).map((w) => w.person?.id))
  const asking = team.filter((p) => !named.has(p.id)).flatMap((person): Wait[] => {
    const open = items.filter((i) => i.forYou === 'open' && i.from.type === 'person' && i.from.personId === person.id).toSorted((a, b) => a.at.localeCompare(b.at))
    return open[0] ? [{ person, project: person.repo, isForUser: true, text: questionsText(open.length), button: 'Show the message', target: { item: open[0].id } }] : []
  })
  return [...stuck, ...queues, ...asking, ...unanswered].toSorted((a, b) => Number(b.isForUser) - Number(a.isForUser))
}
