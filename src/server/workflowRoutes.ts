import type { FastifyInstance, FastifyReply } from 'fastify'
import { z } from 'zod'
import { isSameRole } from '../shared/roles.ts'
import { leads, MOST_STEPS, MOST_TASKS_BETWEEN } from '../shared/workflows.ts'
import type { Workflow } from '../shared/workflows.ts'
import type { HelperRole } from '../shared/types.ts'
import { projectsOf } from './config.ts'
import type { Store } from './store.ts'
import type { HelperFor } from './workflows.ts'

interface Deps { store: Store; helperFor: HelperFor }

const step = z.object({
  id: z.uuid(),
  role: z.string().trim().min(1, 'Please choose who does each step'),
  task: z.string().trim().min(1, 'Please say what is done in each step').max(1000, 'The text of a step is too long'),
  when: z.union([z.object({ every: z.number().int().min(1).max(MOST_TASKS_BETWEEN, `Choose at most ${MOST_TASKS_BETWEEN} tasks`) }), z.enum(['daily', 'asked'])]),
  then: z.enum(['next', 'worker', 'you']),
})
const workflow = z.object({
  repo: z.string(),
  name: z.string().trim().min(1, 'Please enter a name').max(60, 'The name is too long'),
  isDefault: z.boolean(),
  steps: z.array(step).min(1, 'Add at least one step').max(MOST_STEPS, `A workflow can have up to ${MOST_STEPS} steps`),
})

const refuse = (reply: FastifyReply, status: number, message: string) => reply.code(status).send({ message })

export function addWorkflows(app: FastifyInstance, { store, helperFor }: Deps): void {
  /** Null when all is well. A role that was in the workflow before may have a problem now: that is shown, and no reason to lose other changes. */
  const problemOf = ({ id, repo, name, steps }: Workflow, before: Workflow | undefined): string | null => {
    if (!projectsOf(store.config()).includes(repo) || (before && before.repo !== repo)) return 'Unknown project'
    if (store.workflows().some((w) => w.repo === repo && w.id !== id && w.name.toLowerCase() === name.toLowerCase())) return `There is already a workflow “${name}” in this project`
    if (new Set(steps.map((s) => s.id)).size !== steps.length) return 'Two steps have the same id'
    for (const { role } of steps) {
      if (leads(role)) continue
      if (isSameRole(role, 'liaison')) return 'A liaison works in a session of its own, so it can’t be a helper'
      if (!store.roles().some((r) => isSameRole(r.name, role))) return `The role “${role}” no longer exists`
      const problem = before?.steps.some((s) => isSameRole(s.role, role)) ? null : helperFor(repo, role).obstacle
      if (problem) return problem.reason
    }
    return null
  }
  app.get<{ Querystring: { project?: string } }>('/api/workflows/helpers', (request, reply) => {
    const { project } = request.query
    if (!project || !projectsOf(store.config()).includes(project)) return refuse(reply, 404, 'Unknown project')
    return reply.send(store.roles().filter((r) => !leads(r.name) && !isSameRole(r.name, 'liaison')).map(({ name }): HelperRole => ({ name, obstacle: helperFor(project, name).obstacle })))
  })
  app.put<{ Params: { id: string } }>('/api/workflows/:id', (request, reply) => {
    const id = z.uuid().parse(request.params.id)
    const next: Workflow = { id, ...workflow.parse(request.body) }
    const problem = problemOf(next, store.workflows().find((w) => w.id === id))
    if (problem) return refuse(reply, 409, problem)
    const steps = next.steps.map((s) => {
      const print = leads(s.role) ? null : helperFor(next.repo, s.role).print
      return print ? { ...s, print } : s
    })
    store.saveWorkflow({ ...next, steps }, new Date().toISOString())
    return reply.code(204).send()
  })
  app.delete<{ Params: { id: string } }>('/api/workflows/:id', (request, reply) => {
    const found = store.workflows().find((w) => w.id === request.params.id)
    if (found) store.deleteWorkflow(found)
    return reply.code(204).send()
  })
}
