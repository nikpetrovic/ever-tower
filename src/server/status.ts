import type { Status } from '../shared/types.ts'

export interface AgentSession { sessionId: string; name: string; status: Status }

const FROM_CLAUDE: Record<string, Status> = { busy: 'working', waiting: 'waiting' }
const MOST_IMPORTANT_FIRST: Status[] = ['waiting', 'working', 'idle', 'offline']

function toStatus({ pid, status, state }: Record<string, unknown>): Status {
  if (state === 'blocked') return 'waiting'
  if (state === 'done' || pid === undefined) return 'offline'
  return FROM_CLAUDE[String(status)] ?? 'idle'
}

/** Reads the output of `claude agents --json --all`. */
export function parseAgents(json: string): AgentSession[] {
  const list: unknown = JSON.parse(json)
  if (!Array.isArray(list)) throw new Error('Expected a list of agents')
  return list
    .filter((a): a is Record<string, unknown> => typeof a?.sessionId === 'string')
    .map((a) => ({ sessionId: String(a.sessionId), name: String(a.name ?? a.sessionId), status: toStatus(a) }))
}

export function combineStatus(all: Status[]): Status {
  return MOST_IMPORTANT_FIRST.find((s) => all.includes(s)) ?? 'offline'
}
