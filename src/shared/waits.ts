import { answerTo } from './answered.ts'
import { isForUser } from './holdUps.ts'
import type { HoldUp } from './holdUps.ts'
import { isLead } from './lead.ts'
import { neededIn } from './needed.ts'
import { blockOf } from './requests.ts'
import { isPaused, queueKey } from './tasks.ts'
import type { Task } from './tasks.ts'
import type { Item, Party, Person, PersonState } from './types.ts'
import { agoText, sinceWhen, talksWithOutside, withoutAnswer } from './waiting.ts'
import { leads } from './workflows.ts'

/** What the progress depends on: a place on the Tasks page, or a message. */
export type WaitTarget = { project: string; task?: string } | { item: string } | { /** Someone with several open sessions. */ sessionsOf: string }
export interface Wait { /** Null when a project has nobody for its queue. */ person: Person | null; project: string; /** Nothing goes on without the user. */ isForUser: boolean; text: string; button: string; target: WaitTarget; /** Something only the user can provide. */ isMissing?: true }

interface Sources { tasks: Task[]; holdUps: Record<string, HoldUp>; people: Person[]; states: PersonState[]; items: Item[]; now: number }

const questionsText = (n: number) => `Has ${n === 1 ? 'a question' : `${n} questions`} for you.`
const missingText = (text: string): string | null => {
  const missing = neededIn(text).map((n) => n.what.replace(/\s+/g, ' ').replace(/\.$/, ''))
  return missing.length > 0 ? `Needs something only you can provide: ${new Intl.ListFormat('en').format(missing)}.` : null
}
/** What open messages want from the user, and what the button says. */
function ofMessages(open: Item[], button: string, count = open.length): Pick<Wait, 'text' | 'button' | 'isMissing'> {
  const missing = open.flatMap((i) => missingText(i.text) ?? [])
  const questions = count - missing.length
  return missing.length > 0 ? { text: [...missing, questions > 0 && questionsText(questions)].filter(Boolean).join(' '), button: 'See what to do', isMissing: true } : { text: questionsText(count), button }
}

/** Why the queue of `next` stands still. Null when its agent is simply at work. */
function ofQueue(next: Task, { kind, text, cause, ...holdUp }: HoldUp, tasks: Task[], items: Item[]): Omit<Wait, 'person' | 'project'> | null {
  if (kind === 'task' || kind === 'busy') return null
  if (kind === 'before' || kind === 'decision') {
    const before = blockOf(next, tasks)?.before
    const rest = cause ? ` ${cause.text}` : before?.status === 'working' ? ' It is in progress now.' : ''
    const at = cause ?? { repo: before?.repo ?? next.repo, task: before?.id ?? next.id }
    return { isForUser: kind === 'decision' || cause !== undefined, text: text + rest, button: kind === 'decision' ? 'Decide' : at.task ? 'Go to the task' : 'Go to the project', target: { project: at.repo, ...(at.task && { task: at.task }) } }
  }
  const reasons = [{ kind, text, ...holdUp }, ...(holdUp.more ?? [])].map((h) => {
    if (h.kind === 'sessions') return { text: h.text, button: 'Choose which one stays' }
    if (h.kind !== 'asking') return { text: h.text, button: 'See what to do' }
    if (h.isAnswered) return { text: 'Has your answer and still has to go on from there.', button: 'Go to the project' }
    const asked = (h.questions ?? []).flatMap((id) => items.find((i) => i.id === id) ?? [])
    const open = asked.filter((i) => !answerTo(items, i))
    return ofMessages(open, 'Answer', (h.questions?.length ?? 0) - asked.length + open.length)
  })
  const isMissing = reasons.some((r) => 'isMissing' in r)
  return { isForUser: isForUser({ kind, text, ...holdUp }), text: `${reasons.map((r) => r.text).join(' ')} “${next.title}” starts after that.`, button: reasons[0]!.button, target: kind === 'sessions' && holdUp.personId ? { sessionsOf: holdUp.personId } : { project: next.repo }, ...(isMissing && { isMissing: true as const }) }
}

/** Every agent who can't go on, and what it depends on. First those who wait for the user. */
export function waitsOf({ tasks, holdUps, people, states, items, now }: Sources): Wait[] {
  const team = people.filter((p) => !p.former && !p.candidate)
  const doerOf = (t: Task) => team.find((p) => leads(p.role) && p.repo === t.repo && isLead(p.role) === Boolean(t.lead)) ?? null
  const nameOf = (party: Party) => (party.type === 'outside' ? party.name : people.find((p) => party.type === 'person' && p.id === party.personId)?.name ?? 'someone')

  const stuck = tasks.filter((t) => t.status === 'needsYou').map((t): Wait => {
    const missing = missingText(t.report ?? '')
    return { person: doerOf(t), project: t.repo, isForUser: true, text: missing ? `Can’t go on with “${t.title}”. ${missing}` : `Needs you to go on with “${t.title}”.`, button: missing ? 'See what to do' : 'Go to the task', target: { project: t.repo, task: t.id }, ...(missing && { isMissing: true as const }) }
  })
  const queues = Object.entries(holdUps).flatMap(([key, holdUp]): Wait[] => {
    const next = tasks.find((t) => t.status === 'waiting' && queueKey(t) === key)
    const wait = next && ofQueue(next, holdUp, tasks, items)
    return wait ? [{ person: doerOf(next), project: next.repo, ...wait }] : []
  })
  // An agent at work may still go on. One that has stopped after asking probably can't.
  const unanswered = tasks.filter((t) => t.status === 'working').flatMap((t): Wait[] => {
    const person = doerOf(t)
    if (!person || states.find((s) => s.personId === person.id)?.status === 'working') return []
    const asked = withoutAnswer(talksWithOutside(t.repo, people, items, sinceWhen([t], now))).filter((talk) => talk.direction === 'out' && talk.inside.id === person.id)
      .map(({ item, outside }) => ({ person, project: t.repo, isForUser: false, text: `Asked ${nameOf(outside)} ${agoText(item.at, now)}, no answer yet.`, button: 'Show the message', target: { item: item.id } }))
    return asked.length > 0 || !isPaused(t) ? asked : [{ person, project: t.repo, isForUser: false, text: `Paused “${t.title}” without a question for you.`, button: 'Go to the task', target: { project: t.repo, task: t.id } }]
  })
  const named = new Set([...stuck, ...queues].filter((w) => w.isForUser).map((w) => w.person?.id))
  const asking = team.filter((p) => !named.has(p.id)).flatMap((person): Wait[] => {
    const open = items.filter((i) => i.forYou === 'open' && i.from.type === 'person' && i.from.personId === person.id && !answerTo(items, i)).toSorted((a, b) => a.at.localeCompare(b.at))
    return open[0] ? [{ person, project: person.repo, isForUser: true, ...ofMessages(open, 'Show the message'), target: { item: open[0].id } }] : []
  })
  return [...stuck, ...queues, ...asking, ...unanswered].toSorted((a, b) => Number(b.isForUser) - Number(a.isForUser))
}
