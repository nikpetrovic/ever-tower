import type { PiLink, PiSession, Verdict } from './piLink.ts'

interface Deps {
  link: Pick<PiLink, 'list' | 'answer'>
  /** The output of `claude agents --json --all`. */
  listAgents: () => Promise<string>
  take: (sessions: PiSession[]) => void
}

/** Which session each running process of Claude Code is in now. */
function sessionsByProcess(json: string): Map<number, string> {
  try {
    const list: unknown = JSON.parse(json)
    return new Map((Array.isArray(list) ? list : []).flatMap((a) => (typeof a?.pid === 'number' && typeof a.sessionId === 'string' ? [[a.pid, a.sessionId] as const] : [])))
  } catch {
    // Whoever needs the list reports the problem.
    return new Map()
  }
}

/** What agents in Claude Code want to send. A resumed session has a new ID, but its message tool only knows the first one. */
export function createClaudeMail({ link, listAgents, take }: Deps) {
  let startedAs: ReadonlyMap<string, string> = new Map()
  return {
    /** Takes what is waiting, and gives back the list of agents. */
    async look(): Promise<string> {
      const [agents, sessions] = await Promise.allSettled([listAgents(), link.list()])
      if (sessions.status === 'fulfilled') {
        const now = agents.status === 'fulfilled' ? sessionsByProcess(agents.value) : new Map<number, string>()
        const found = sessions.value.map((s) => ({ ...s, sessionId: now.get(s.parent ?? -1) ?? s.sessionId, before: s.sessionId }))
        startedAs = new Map(found.map((s) => [s.sessionId, s.before]))
        take(found.map(({ before, ...s }) => s))
      } else {
        // Without the message tool there may still be nothing wrong.
        console.error(sessions.reason)
      }
      if (agents.status === 'rejected') throw agents.reason
      return agents.value
    },
    reply: (sessionId: string, id: string, verdict: Verdict): Promise<boolean> => link.answer(startedAs.get(sessionId) ?? sessionId, id, verdict),
  }
}
