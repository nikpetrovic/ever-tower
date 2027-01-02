import { existsSync } from 'node:fs'
import type { FastifyInstance, FastifyReply } from 'fastify'
import type { Person, PersonState } from '../shared/types.ts'
import type { Closer } from './closer.ts'
import type { Collector } from './collector.ts'
import type { Store } from './store.ts'
import type { Woken } from './wake.ts'

interface Deps {
  store: Pick<Store, 'people' | 'isOfCandidate'>; collector: Pick<Collector, 'states' | 'refreshStates'>; closer: Pick<Closer, 'look' | 'close'>
  /** Continues a closed session in the background. */ wake: (sessionId: string) => Promise<Woken>
}
const refuse = (reply: FastifyReply, status: number, message: string) => reply.code(status).send({ message })

/** Starts an agent in Claude Code again, or restarts it, after the user's click. The session and its history stay the same. */
export function addStart(app: FastifyInstance, { store, collector, closer, wake }: Deps): void {
  const underWay = new Set<string>()

  const start = async (state: PersonState | undefined): Promise<string | null> => {
    if (!state?.asleep || state.sessions.length > 0) return 'This agent is running already, or has no earlier session.'
    const woken = await wake(state.asleep.sessionId)
    return woken.ok ? null : woken.reason
  }
  const restart = async (state: PersonState | undefined, { name }: Person): Promise<string | null> => {
    const [session, ...others] = state?.consoles ?? []
    if (!session?.sessionId || session.tool || others.length > 0) return 'EverTower can only restart someone with one open session in Claude Code.'
    // Whatever would keep it from starting again has to be known before it is closed.
    if (store.isOfCandidate(session.sessionId) && !session.attachId) return `${name} would lose the limits of a candidate.`
    const { cwd } = (await closer.look()).get(session.sessionId) ?? {}
    if (!cwd || !existsSync(cwd)) return `${name} wasn’t restarted, because the folder of the session wasn’t found.`
    const problem = await closer.close(session.sessionId)
    if (problem) return `${name} wasn’t restarted. ${problem}`
    const woken = await wake(session.sessionId)
    return woken.ok ? null : `${name} is closed now, but didn’t start again. ${woken.reason} Click Start to try again.`
  }

  for (const [what, work] of Object.entries({ start, restart })) app.post<{ Params: { id: string } }>(`/api/people/:id/${what}`, async (request, reply) => {
    const person = store.people().find((p) => p.id === request.params.id)
    if (!person) return refuse(reply, 404, 'This agent is unknown')
    if (underWay.has(person.id)) return refuse(reply, 409, `${person.name} is being started already.`)
    underWay.add(person.id)
    try {
      await collector.refreshStates()
      const state = collector.states().find((s) => s.personId === person.id)
      const problem = state?.roleProblem ? state.roleProblem.reason : await work(state, person)
      return problem ? refuse(reply, 409, problem) : reply.code(204).send()
    } finally {
      underWay.delete(person.id)
      await collector.refreshStates()
    }
  })
}
