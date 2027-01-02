import { randomUUID } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { isOver } from '../shared/trash.ts'
import type { TrashEntry, TrashKind } from '../shared/trash.ts'
import type { Store } from './store.ts'

/** Puts it back. Gives the reason when that isn't possible at the moment. */
type Restorer = (content: unknown) => string | null
export type Trash = ReturnType<typeof createTrash>

/** What the user deleted, for some days. Each kind is put back by the part of EverTower that it belongs to. */
export function createTrash(store: Store) {
  const restorers = new Map<TrashKind, Restorer>()
  const forget = (isMeant: (e: TrashEntry) => boolean) => store.transaction(() => {
    for (const e of store.trash().filter(isMeant)) {
      // The task itself stays without its text: its draft is still in an old reply, and would come back.
      if (e.kind === 'task' || e.kind === 'request') (e.content as string[]).forEach(store.forgetTask)
      store.dropTrash(e.id)
    }
  })
  const tidy = () => forget((e) => isOver(e, Date.now()))
  tidy()
  return {
    put(entry: Pick<TrashEntry, 'kind' | 'name' | 'project'>, content: unknown): void {
      tidy()
      store.addTrash({ ...entry, id: randomUUID(), at: new Date().toISOString(), content })
    },
    restores<T>(kind: TrashKind, fn: (content: T) => string | null): void { restorers.set(kind, fn as Restorer) },
    /** Newest first. */
    list(): TrashEntry[] {
      tidy()
      return store.trash().map(({ content: _, ...entry }) => entry)
    },
    /** Deletes these for good. */
    deleteForever: (ids: string[]): void => forget((e) => ids.includes(e.id)),
    /** The name of what these tasks were deleted with. */
    holderOf: (tasks: string[]): string | undefined => store.trash().find((e) => (e.kind === 'task' || e.kind === 'request') && (e.content as string[]).some((id) => tasks.includes(id)))?.name,
    restore(id: string): { status: 204 } | { status: 404 | 409; message: string } {
      tidy()
      const entry = store.trash().find((e) => e.id === id)
      const restorer = entry && restorers.get(entry.kind)
      if (!restorer) return { status: 404, message: 'This is no longer in the trash' }
      const problem = restorer(entry.content)
      if (problem) return { status: 409, message: problem }
      store.dropTrash(id)
      return { status: 204 }
    },
  }
}

export function addTrash(app: FastifyInstance, trash: Trash): void {
  app.get('/api/trash', () => trash.list())
  app.delete<{ Params: { id: string } }>('/api/trash/:id', (request, reply) => {
    trash.deleteForever([request.params.id])
    return reply.code(204).send()
  })
  // With the ids that the user saw, so that nothing goes that was deleted in the meantime.
  app.post('/api/trash/empty', (request, reply) => {
    const body = z.object({ ids: z.array(z.string()) }).safeParse(request.body)
    if (!body.success) return reply.code(400).send({ message: 'The list of things to delete is missing' })
    trash.deleteForever(body.data.ids)
    return reply.code(204).send()
  })
  app.post<{ Params: { id: string } }>('/api/trash/:id/restore', (request, reply) => {
    const { status, ...rest } = trash.restore(request.params.id)
    return reply.code(status).send(status === 204 ? undefined : rest)
  })
}
