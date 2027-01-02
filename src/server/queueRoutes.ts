import { randomUUID } from 'node:crypto'
import type { FastifyInstance, FastifyReply } from 'fastify'
import { z } from 'zod'
import { broughtBack, canRest, onHold, isNeeded, needsDecision, requestProblem, requestsIn } from '../shared/requests.ts'
import { queueKey } from '../shared/tasks.ts'
import type { Task } from '../shared/tasks.ts'
import { projectsOf } from './config.ts'
import type { Queue } from './queue.ts'
import type { Store } from './store.ts'
import type { Trash } from './trash.ts'

const text = z.string().trim().max(10_000, 'The text is too long')
const content = z.object({
  repo: z.string(),
  title: z.string().trim().min(1, 'Please enter a title').max(120, 'The title is too long'),
  goal: text.min(1, 'Please say what should be reached'),
  notIncluded: text, doneWhen: text,
  workflow: z.string().nullable(),
  lead: z.boolean().default(false),
})
/** What the page showed, so that nobody approves something else. */
const action = z.object({ do: z.enum(['queue', 'draft', 'hold', 'back', 'next', 'done', 'again']), seen: content.omit({ workflow: true }).optional() })
const shown = content.omit({ workflow: true }).extend({ id: z.string() })
const started = z.object({ /** Which tasks of the request: those never started, or those on hold. */ from: z.enum(['draft', 'onHold']).default('draft'), seen: z.array(shown) })
const decided = z.object({ text, /** The result the user has read. */ seen: z.string().nullable(), /** The questions and answers about it that the page showed. */ talk: z.array(z.string()).max(1000).default([]) })
const SHOWN = ['repo', 'title', 'goal', 'notIncluded', 'doneWhen'] as const
type Shown = Pick<Task, (typeof SHOWN)[number] | 'lead'>
const isAsShown = (a: Shown, b: Shown): boolean => SHOWN.every((k) => a[k] === b[k]) && Boolean(a.lead) === Boolean(b.lead)
const CHANGED = 'This task has changed in the meantime. Look at it again.'
const refuse = (reply: FastifyReply, status: number, message: string) => reply.code(status).send({ message })

/** The user's own buttons. Agents have no way in here: they only write drafts in their replies. */
export function addQueue(app: FastifyInstance, { store, queue, changed, trash }: { store: Store; queue: Queue; changed: () => void; trash: Trash }): void {
  const find = (id: string) => store.tasks().find((t) => t.id === id)
  const problemWith = ({ repo, workflow, lead }: Pick<Task, 'repo' | 'workflow' | 'lead'>): string | null => {
    if (!projectsOf(store.config()).includes(repo)) return `EverTower knows no project called “${repo}”. Choose one.`
    return workflow !== null && !store.workflows().some((w) => w.repo === repo && w.name === workflow && Boolean(w.lead) === Boolean(lead)) ? 'This workflow no longer exists in the project, or someone else leads it' : null
  }
  const finish = (reply: FastifyReply, isSaved: boolean) => {
    if (!isSaved) return refuse(reply, 409, CHANGED)
    changed()
    queue.look()
    return reply.code(204).send()
  }

  app.post('/api/tasks', (request, reply) => {
    const next = content.parse(request.body)
    const problem = problemWith(next)
    if (problem) return refuse(reply, 400, problem)
    const task: Task = { ...next, id: randomUUID(), status: 'draft', position: queue.lastPlace(next.repo) + 1, at: new Date().toISOString(), author: null, startedAt: null, endedAt: null, report: null }
    store.addTask(task)
    changed()
    return reply.code(201).send(task)
  })
  app.put<{ Params: { id: string } }>('/api/tasks/:id', (request, reply) => {
    const task = find(request.params.id)
    if (!task) return refuse(reply, 404, 'This task no longer exists')
    if (!canRest(task) && task.status !== 'onHold') return refuse(reply, 409, 'The worker already has this task. Write to the worker instead.')
    const next = content.parse(request.body)
    const problem = problemWith(next)
    if (problem) return refuse(reply, 400, problem)
    return finish(reply, store.updateTask({ ...task, ...next, ...(next.repo !== task.repo && { position: queue.lastPlace(next.repo) + 1 }) }, task.status))
  })
  app.post<{ Params: { id: string } }>('/api/tasks/:id/actions', (request, reply) => {
    const task = find(request.params.id)
    if (!task) return refuse(reply, 404, 'This task no longer exists')
    const { do: what, seen } = action.parse(request.body)
    const last = queue.lastPlace(task.repo) + 1
    if (what === 'queue' && task.status === 'draft') {
      if (task.request) return refuse(reply, 409, 'This task belongs to a request. Start it there.')
      const problem = problemWith(task)
      if (problem) return refuse(reply, 400, problem)
      if (!seen || !isAsShown(seen, task)) return refuse(reply, 409, CHANGED)
      return finish(reply, store.updateTask({ ...task, status: 'waiting', position: last }, task.status))
    }
    if (what === 'back' && task.status === 'onHold') {
      const problem = task.wasDraft ? null : problemWith(task)
      if (problem) return refuse(reply, 400, problem)
      if (!seen || !isAsShown(seen, task)) return refuse(reply, 409, CHANGED)
      return finish(reply, store.updateTask({ ...broughtBack(task), position: last }, 'onHold'))
    }
    if (what === 'draft' && (task.status === 'waiting' || task.status === 'onHold')) return finish(reply, store.updateTask({ ...task, status: 'draft' }, task.status))
    if (what === 'hold' && canRest(task)) return finish(reply, store.updateTask(onHold(task), task.status))
    if (what === 'next' && task.status === 'waiting') {
      const first = Math.min(...store.tasks().filter((t) => queueKey(t) === queueKey(task) && t.status === 'waiting').map((t) => t.position))
      return finish(reply, store.updateTask({ ...task, position: first - 1 }, 'waiting'))
    }
    // The worker may have forgotten to say so, or the task has become pointless.
    if (what === 'done' && (task.status === 'working' || task.status === 'needsYou')) return finish(reply, store.updateTask({ ...task, status: 'done', endedAt: new Date().toISOString() }, task.status))
    if (what === 'again' && (task.status === 'needsYou' || task.status === 'done')) return finish(reply, store.updateTask({ ...task, status: 'draft', position: last, startedAt: null, endedAt: null, report: null, file: undefined, ...(task.request && { request: { ...task.request, decision: null } }) }, task.status))
    return refuse(reply, 409, CHANGED)
  })
  app.delete<{ Params: { id: string } }>('/api/tasks/:id', (request, reply) => {
    const task = find(request.params.id)
    if (task && isNeeded(task, store.tasks())) return refuse(reply, 409, 'Other tasks of the request need this one. Delete those first, or the whole request.')
    if (task && !store.deleteTask(task.id)) return refuse(reply, 409, 'The worker has this task at the moment. Mark it as done first.')
    if (task) trash.put({ kind: 'task', name: task.title, project: task.repo }, [task.id])
    changed()
    return reply.code(204).send()
  })
  for (const kind of ['task', 'request'] as const) trash.restores<string[]>(kind, (ids) => {
    store.transaction(() => ids.forEach(store.undeleteTask))
    const all = store.tasks()
    const needed = all.filter((t) => ids.includes(t.id)).flatMap((t) => t.request?.after ?? []).filter((id) => !all.some((t) => t.id === id))
    const holder = trash.holderOf(needed)
    if (holder !== undefined) {
      ids.forEach(store.deleteTask)
      return `This task needs another one that is in the trash too. Restore “${holder}” first.`
    }
    changed()
    queue.look()
    return null
  })

  const findRequest = (id: string) => requestsIn(store.tasks()).find((r) => r.id === id)
  /** One click for all tasks of a request, exactly as the page showed them. */
  app.post<{ Params: { id: string } }>('/api/requests/:id/start', (request, reply) => {
    const found = findRequest(request.params.id)
    if (!found) return refuse(reply, 404, 'This request no longer exists')
    const { from, seen } = started.parse(request.body)
    const drafts = found.tasks.filter((t) => t.status === from)
    const isAsSeen = seen.length === drafts.length && drafts.every((t) => seen.some((s) => s.id === t.id && isAsShown(s, t)))
    if (drafts.length === 0 || !isAsSeen) return refuse(reply, 409, 'This request has changed in the meantime. Look at it again.')
    const projects = projectsOf(store.config())
    const problem = drafts.every((t) => t.wasDraft) ? null : requestProblem(found, projects, found.tasks.filter(queue.hasWorker).map(queueKey)) ?? drafts.map(problemWith).find((p) => p !== null)
    if (problem) return refuse(reply, 400, problem)
    // In their order, so that they also have it within one project.
    return finish(reply, drafts.map((t) => store.updateTask({ ...(from === 'onHold' ? broughtBack(t) : { ...t, status: 'waiting' as const }), position: queue.lastPlace(t.repo) + 1 }, from)).every(Boolean))
  })
  /** Everything that hasn't begun. What is done stays, also a decision that is still open. */
  app.post<{ Params: { id: string } }>('/api/requests/:id/hold', (request, reply) => {
    const found = findRequest(request.params.id)
    if (!found) return refuse(reply, 404, 'This request no longer exists')
    const open = found.tasks.filter(canRest)
    if (open.length === 0) return refuse(reply, 409, 'Nothing in this request can go on hold at the moment.')
    return finish(reply, open.map((t) => store.updateTask(onHold(t), t.status)).every(Boolean))
  })
  app.delete<{ Params: { id: string } }>('/api/requests/:id', (request, reply) => {
    const found = findRequest(request.params.id)
    const tasks = found?.tasks ?? []
    if (tasks.some((t) => t.status === 'working' || t.status === 'needsYou')) return refuse(reply, 409, 'A worker has one of these tasks at the moment. Mark it as done first.')
    tasks.forEach((t) => store.deleteTask(t.id))
    if (found) trash.put({ kind: 'request', name: found.name }, tasks.map((t) => t.id))
    changed()
    queue.look()
    return reply.code(204).send()
  })
  app.post<{ Params: { id: string } }>('/api/tasks/:id/decision', (request, reply) => {
    const task = find(request.params.id)
    if (!task) return refuse(reply, 404, 'This task no longer exists')
    const { text: decision, seen, talk } = decided.parse(request.body)
    if (!needsDecision(task, store.tasks()) || seen !== task.report || JSON.stringify(talk) !== JSON.stringify(queue.talkOf(task))) return refuse(reply, 409, CHANGED)
    return finish(reply, store.updateTask({ ...task, request: { ...task.request!, decision, talk } }, 'done'))
  })
}
