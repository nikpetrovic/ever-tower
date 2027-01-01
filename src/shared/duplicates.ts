import type { Tool } from './tools.ts'
import type { Status } from './types.ts'

/** One of several open sessions of the same agent, with what the user needs to choose. */
export interface OpenSession {
  sessionId: string; name: string; status: Status; tool: Tool
  lastActive: string | null
  /** The title of the task it works on. */ task: string | null
  /** An open question for the user. */ asks: boolean
  /** The last thing it said to the user. */ said: string | null
  /** Why it can't be closed now. */ blocked: string | null
  /** Opens it again. */ command: string | null
}

const weight = ({ task, status, asks }: OpenSession): number => (task !== null ? 3 : status === 'working' ? 2 : asks || status === 'waiting' ? 1 : 0)

/** The one that loses most when it is closed. */
export const recommended = (sessions: OpenSession[]): string | undefined =>
  sessions.toSorted((a, b) => weight(b) - weight(a) || (b.lastActive ?? '').localeCompare(a.lastActive ?? ''))[0]?.sessionId

export const doingOf = ({ task, status, asks }: OpenSession): string =>
  task !== null ? `Works on “${task}”` : status === 'working' ? 'Is working right now' : asks || status === 'waiting' ? 'Waits for your answer' : 'Has nothing to do'
