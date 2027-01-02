import type { FastifyInstance, FastifyReply } from 'fastify'
import { z } from 'zod'
import { isSameRole, needsProjects } from '../shared/roles.ts'
import { leaderRole, leads, MOST_STEPS, MOST_TASKS_BETWEEN } from '../shared/workflows.ts'
import type { Workflow } from '../shared/workflows.ts'
import type { HelperRole } from '../shared/types.ts'
import { projectsOf } from './config.ts'
import type { Store } from './store.ts'
import type { Trash } from './trash.ts'
import type { HelperFor } from './workflows.ts'

interface Deps { store: Store; trash: Trash; helperFor: HelperFor; /** Lets the research lead start these. Gives the reason when that isn't possible. */ allowHelpers: (agents: string[]) => string | null }

const step = z.object({
  id: z.uuid(),
  role: z.string().trim().min(1, 'Please choose who does each step'),
  task: z.string().trim().min(1, 'Please say what is done in each step').max(1000, 'The text of a step is too long'),
  when: z.union([z.object({ every: z.number().int().min(1).max(MOST_TASKS_BETWEEN, `Choose at most ${MOST_TASKS_BETWEEN} tasks`) }), z.enum(['daily', 'asked'])]),
  then: z.enum(['next', 'worker', 'you']),
  print: z.string().max(100).optional(),
})
const workflow = z.object({
  repo: z.string(),
  name: z.string().trim().min(1, 'Please enter a name').max(60, 'The name is too long'),
  isDefault: z.boolean(),
  lead: z.boolean().optional(),
  steps: z.array(step).min(1, 'Add at least one step').max(MOST_STEPS, `A workflow can have up to ${MOST_STEPS} steps`),
})

const refuse = (reply: FastifyReply, status: number, message: string) => reply.code(status).send({ message })

export function addWorkflows(app: FastifyInstance, { store, helperFor, allowHelpers, trash }: Deps): void {
  /** Null when all is well. A role that was in the workflow before may have a problem now: that is shown, and no reason to lose other changes. */
  const problemOf = ({ id, repo, name, steps, lead }: Workflow, before: Workflow | undefined): string | null => {
    if (!projectsOf(store.config()).includes(repo) || (before && before.repo !== repo)) return 'Unknown project'
    if (store.workflows().some((w) => w.repo === repo && w.id !== id && w.name.toLowerCase() === name.toLowerCase())) return `There is already a workflow “${name}” in this project`
    if (new Set(steps.map((s) => s.id)).size !== steps.length) return 'Two steps have the same id'
    for (const { id: stepId, role, print } of steps) {
      if (isSameRole(role, leaderRole(lead))) continue
      if (leads(role)) return `The ${leaderRole(lead)} leads this workflow, so a ${role} can’t do a step in it`
      // Only what the page has shown can be accepted: the instructions as they are now, or still the earlier ones.
      const isKnown = print === undefined || before?.steps.some((s) => s.id === stepId && isSameRole(s.role, role) && s.print === print)
      if (!isKnown && helperFor(repo, role, undefined, lead).print !== print) return `The instructions of the ${role} have just changed. Open the workflow again to see them`
      if (isSameRole(role, 'liaison') || needsProjects(role)) return `A ${role} works in a session of its own, so it can’t be a helper`
      if (!store.roles().some((r) => isSameRole(r.name, role))) return `The role “${role}” no longer exists`
      const problem = Boolean(before?.lead) === Boolean(lead) && before?.steps.some((s) => isSameRole(s.role, role)) ? null : helperFor(repo, role, undefined, lead).obstacle
      if (problem) return problem.reason
    }
    return null
  }
  /** Exactly the helpers of all workflows that the lead leads. */
  const allow = (workflows: Workflow[]): string | null => allowHelpers([...new Set(workflows.filter((w) => w.lead).flatMap((w) => w.steps.filter((s) => !leads(s.role)).flatMap((s) => { const { agent, obstacle } = helperFor(w.repo, s.role, undefined, true); return agent && !obstacle ? [agent] : [] })))])
  app.get<{ Querystring: { project?: string; lead?: string } }>('/api/workflows/helpers', (request, reply) => {
    const { project, lead } = request.query
    if (!project || !projectsOf(store.config()).includes(project)) return refuse(reply, 404, 'Unknown project')
    return reply.send(store.roles().filter((r) => !leads(r.name) && !isSameRole(r.name, 'liaison') && !needsProjects(r.name)).map(({ name }): HelperRole => {
      const { obstacle, print, text } = helperFor(project, name, undefined, lead === 'yes')
      return { name, obstacle, print, text }
    }))
  })
  app.put<{ Params: { id: string } }>('/api/workflows/:id', (request, reply) => {
    const id = z.uuid().parse(request.params.id)
    const next: Workflow = { id, ...workflow.parse(request.body) }
    const problem = problemOf(next, store.workflows().find((w) => w.id === id))
    if (problem) return refuse(reply, 409, problem)
    const others = store.workflows().filter((w) => w.id !== id)
    const refused = next.lead || store.workflows().some((w) => w.id === id && w.lead) ? allow([...others, next]) : null
    if (refused) return refuse(reply, 409, refused)
    store.saveWorkflow(next, new Date().toISOString())
    return reply.code(204).send()
  })
  trash.restores<Workflow & { at: string }>('workflow', ({ at, ...flow }) => {
    const problem = problemOf(flow, flow) ?? (flow.lead ? allow([...store.workflows(), flow]) : null)
    if (!problem) store.saveWorkflow(flow, at)
    return problem
  })
  app.delete<{ Params: { id: string } }>('/api/workflows/:id', (request, reply) => {
    const found = store.workflows().find((w) => w.id === request.params.id)
    if (found) {
      store.deleteWorkflow(found)
      trash.put({ kind: 'workflow', name: found.name, project: found.repo }, found)
    }
    if (found?.lead) allow(store.workflows())
    return reply.code(204).send()
  })
}
