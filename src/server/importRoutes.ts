import type { FastifyInstance, FastifyReply } from 'fastify'
import { z } from 'zod'
import { EXAMPLE, importText, isKnownTool, isProtected } from '../shared/imports.ts'
import { isSameRole } from '../shared/roles.ts'
import type { Role } from '../shared/types.ts'
import { leads } from '../shared/workflows.ts'
import { AdviceRefused } from './advice.ts'
import type { Adviser } from './advice.ts'
import { checkImport, LONGEST_INSTRUCTIONS, MOST_BYTES } from './importFile.ts'
import type { ImportFolder } from './importFolder.ts'
import type { OwnRoles } from './ownRoles.ts'
import type { Store } from './store.ts'

const text = z.object({ text: z.string().max(MOST_BYTES, 'The file is too large') })
const roleText = {
  description: z.string().trim().max(500, 'The description is too long'),
  instructions: z.string().trim().min(1, 'Please write instructions').max(LONGEST_INSTRUCTIONS, 'The instructions are too long'),
  tools: z.array(z.string().max(200).refine((t) => isKnownTool(t) && !/[\r\n]/.test(t), 'There is a tool that doesn’t exist')).max(50).nullable(),
}
const content = z.object({ name: z.string().trim().min(1, 'Please enter a name').max(40, 'The name is too long'), ...roleText })
const replacement = z.object({ id: z.string(), before: z.string().max(100), ...roleText })
const refuse = (reply: FastifyReply, status: number, message: string) => reply.code(status).send({ message })
const NO_ANSWER = 'No AI tool on this computer has given a usable answer. You can go on without it.'

interface Deps { store: Store; ownRoles: OwnRoles; roles: () => Role[]; imports: ImportFolder; adviser: Adviser }

export function addImports(app: FastifyInstance, { store, ownRoles, roles, imports, adviser }: Deps): void {
  app.post('/api/imports/check', (request, reply) => reply.send(checkImport(text.parse(request.body).text)))
  app.get('/api/imports/example', (_request, reply) => reply.header('content-type', 'text/markdown; charset=utf-8').header('content-disposition', 'attachment; filename="workflow.md"').send(EXAMPLE))
  app.get<{ Params: { file: string } }>('/api/imports/files/:file', (request, reply) => {
    const found = imports.textOf(request.params.file)
    return found ? reply.header('cache-control', 'no-store').send(found) : refuse(reply, 404, 'This file is no longer there')
  })
  app.post<{ Params: { file: string } }>('/api/imports/files/:file/used', (request, reply) => {
    const { hash, workflow } = z.object({ hash: z.string().max(100), workflow: z.uuid() }).parse(request.body)
    if (!store.workflows().some((w) => w.id === workflow)) return refuse(reply, 404, 'This workflow no longer exists')
    // Changed in the meantime: it is then shown as changed, or as new.
    imports.use(request.params.file, hash, workflow)
    return reply.code(204).send()
  })
  app.post('/api/imports/roles', (request, reply) => {
    const { create, replace } = z.object({ create: z.array(content).max(30), replace: z.array(replacement).max(30) }).parse(request.body)
    const problem = ownRoles.save(create, replace)
    return problem ? refuse(reply, 409, problem) : reply.code(204).send()
  })
  const advise = async (reply: FastifyReply, work: () => Promise<object | null>) => {
    try {
      const answer = await work()
      return answer ? await reply.send(answer) : refuse(reply, 502, NO_ANSWER)
    } catch (error) {
      if (error instanceof AdviceRefused) return refuse(reply, 409, error.message)
      throw error
    }
  }
  app.post('/api/imports/review', (request, reply) => {
    const { text: file } = text.parse(request.body)
    return advise(reply, () => adviser.review(file, store.roles().map(({ name, description }) => ({ name, description }))))
  })
  app.post('/api/roles/merge', (request, reply) => {
    const { a, b } = z.object({ a: content, b: content }).parse(request.body)
    return advise(reply, () => adviser.merge(a, b))
  })
  app.get<{ Params: { id: string } }>('/api/roles/:id/details', (request, reply) => {
    const found = ownRoles.details(request.params.id)
    return found ? reply.header('cache-control', 'no-store').send(found) : refuse(reply, 404, 'The instructions of this role can’t be read')
  })
  app.get<{ Params: { id: string } }>('/api/workflows/:id/export', (request, reply) => {
    const workflow = store.workflows().find((w) => w.id === request.params.id)
    if (!workflow) return refuse(reply, 404, 'This workflow no longer exists')
    const used = roles().filter((r) => !leads(r.name) && !isProtected(r) && workflow.steps.some((s) => isSameRole(s.role, r.name)))
    const file = importText(workflow.name, workflow.steps, used.flatMap((r) => ownRoles.details(r.id) ?? []), workflow.lead)
    const name = workflow.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'workflow'
    return reply.header('content-type', 'text/markdown; charset=utf-8').header('content-disposition', `attachment; filename="${name}.md"`).send(file)
  })
}
