import type { FastifyInstance, FastifyReply } from 'fastify'
import { z } from 'zod'
import type { OpenSession } from '../shared/duplicates.ts'
import { isLead } from '../shared/lead.ts'
import { resumeCommand, TOOL_NAMES } from '../shared/tools.ts'
import type { Tool } from '../shared/tools.ts'
import type { Console, Item } from '../shared/types.ts'
import type { Closer } from './closer.ts'
import type { Collector } from './collector.ts'
import { quote } from './roleCheck.ts'
import type { Store } from './store.ts'

const chosen = z.object({ keep: z.string().min(1), close: z.array(z.string().min(1)).min(1).max(20) })
const refuse = (reply: FastifyReply, status: number, message: string) => reply.code(status).send({ message })

interface Deps { store: Pick<Store, 'tasks' | 'stepsBetween' | 'people'>; collector: Pick<Collector, 'states' | 'items' | 'refreshStates'>; closer: Closer }

/** The open sessions of one agent, and the user's choice which of them stays. */
export function addSessions(app: FastifyInstance, { store, collector, closer }: Deps): void {
  const consolesOf = (personId: string): (Console & { sessionId: string })[] =>
    (collector.states().find((s) => s.personId === personId)?.consoles ?? []).flatMap((c) => (c.sessionId ? [{ ...c, sessionId: c.sessionId }] : []))
  const saidBy = (personId: string): Item[] => collector.items()
    .filter((i) => i.kind === 'closing' && i.from.type === 'person' && i.from.personId === personId && i.sessionId).toSorted((a, b) => a.at.localeCompare(b.at))
  /** The running task, and the session that last wrote about it. */
  const workOf = (personId: string, said: Item[], ids: string[]): { title: string; sessionId: string } | null => {
    const person = store.people().find((p) => p.id === personId)
    const task = person && store.tasks().find((t) => t.repo === person.repo && (t.status === 'working' || t.status === 'needsYou') && t.startedAt !== null && Boolean(t.lead) === isLead(person.role))
    if (!task) return null
    const signs = [...said.filter((i) => i.at > task.startedAt!).map((i) => ({ at: i.at, id: i.sessionId! })), ...store.stepsBetween(task.startedAt!, null).map((s) => ({ at: s.at, id: s.session }))]
    const last = signs.filter((s) => ids.includes(s.id)).toSorted((a, b) => a.at.localeCompare(b.at)).at(-1)
    return last ? { title: task.title, sessionId: last.id } : null
  }

  app.get<{ Params: { id: string } }>('/api/people/:id/sessions', async (request, reply) => {
    const { id } = request.params
    const consoles = consolesOf(id)
    const seen = await closer.look()
    const said = saidBy(id)
    const work = workOf(id, said, consoles.map((c) => c.sessionId))
    const sessions = consoles.map(({ sessionId, name, status, tool: other }): OpenSession => {
      const tool: Tool = other ?? 'claude'
      const own = said.filter((i) => i.sessionId === sessionId)
      const known = tool === 'claude' ? seen.get(sessionId) : undefined
      return {
        sessionId, name, status, tool, lastActive: known?.lastActive ?? own.at(-1)?.at ?? null,
        task: work?.sessionId === sessionId ? work.title : null, asks: own.some((i) => i.forYou === 'open'), said: own.at(-1)?.text ?? null,
        blocked: tool !== 'claude' ? `EverTower doesn’t close ${TOOL_NAMES[tool]}. Close it in its terminal.` : known ? known.blocked : 'It is closing right now.',
        command: known?.cwd ? `cd ${quote(known.cwd)} && ${resumeCommand(tool, sessionId)}` : null,
      }
    })
    return reply.header('cache-control', 'no-store').send({ sessions })
  })

  app.post<{ Params: { id: string } }>('/api/people/:id/sessions/close', async (request, reply) => {
    const { keep, close } = chosen.parse(request.body)
    await collector.refreshStates()
    const own = consolesOf(request.params.id)
    if (close.includes(keep) || !own.some((c) => c.sessionId === keep)) return refuse(reply, 409, 'The session you want to keep is closed. Look at them again.')
    const wanted = [...new Set(close)].flatMap((id) => own.find((c) => c.sessionId === id) ?? [])
    if (wanted.some((c) => c.tool)) return refuse(reply, 409, 'EverTower only closes sessions of Claude Code.')
    try {
      for (const { sessionId, name } of wanted) {
        const problem = await closer.close(sessionId)
        if (problem) return refuse(reply, 409, `“${name}” is still open. ${problem}`)
      }
    } finally {
      await collector.refreshStates()
    }
    return reply.code(204).send()
  })
}
