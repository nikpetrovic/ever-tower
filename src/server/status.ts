import type { Status } from '../shared/types.ts'

export interface AgentSession { sessionId: string; name: string; status: Status; attachId: string | null; cwd: string | null }

const FROM_CLAUDE: Record<string, Status> = { busy: 'working', waiting: 'waiting' }
const MOST_IMPORTANT_FIRST: Status[] = ['waiting', 'working', 'standby', 'idle', 'offline']

function toStatus({ pid, status, state }: Record<string, unknown>): Status {
  // Closed sessions stay in the list with their last state, but only a running process gets messages.
  if (typeof pid !== 'number') return 'offline'
  return FROM_CLAUDE[String(status)] ?? (state === 'blocked' ? 'standby' : 'idle')
}

/** The page shows this ID in a command to copy, so it must look like one. */
const toAttachId = ({ kind, id }: Record<string, unknown>) => (kind === 'background' && typeof id === 'string' && /^[0-9a-f]+$/.test(id) ? id : null)

/** Reads the output of `claude agents --json --all`. */
export function parseAgents(json: string): AgentSession[] {
  const list: unknown = JSON.parse(json)
  if (!Array.isArray(list)) throw new Error('Expected a list of agents')
  return list
    .filter((a): a is Record<string, unknown> => typeof a?.sessionId === 'string')
    .map((a) => ({ sessionId: String(a.sessionId), name: String(a.name ?? a.sessionId), status: toStatus(a), attachId: toAttachId(a), cwd: typeof a.cwd === 'string' ? a.cwd : null }))
}

export function combineStatus(all: Status[]): Status {
  return MOST_IMPORTANT_FIRST.find((s) => all.includes(s)) ?? 'offline'
}
