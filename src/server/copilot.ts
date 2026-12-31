import { join } from 'node:path'
import { stepsEvent } from './transcript.ts'
import type { RawEvent } from './transcript.ts'

/** Marks Copilot's sessions among the others. No agent file has a name like this. */
export const COPILOT_AGENT = '(github copilot)'

/** Session IDs become part of a path, so nothing else may look like one. */
export const isSessionId = (id: string): boolean => /^[\w-]+$/.test(id)
export const copilotFile = (dir: string, sessionId: string): string => join(dir, 'session-state', sessionId, 'events.jsonl')

type Json = Record<string, unknown>
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Copilot itself writes to its agent too, for example when a command has ended. Only the user's messages have no source. */
const isFromUser = (data: Json) => data.source === undefined || data.source === 'user'

/** Not every model says which text is its last one. Without that, it is a whole text after which no tool is used. */
const isFinal = ({ phase, toolRequests, chunkCount }: Json) =>
  phase === 'final_answer' || (phase === undefined && chunkCount === undefined && (!Array.isArray(toolRequests) || toolRequests.length === 0))

const CHANGING = ['apply_patch', 'edit', 'create', 'str_replace_editor']
const hasTime = (t: unknown): t is string => typeof t === 'string' && !Number.isNaN(Date.parse(t))

function parseEvent({ type, id, timestamp, agentId, data }: Json, sessionId: string, personId: string): RawEvent[] | null {
  if (type === 'session.start') {
    const cwd = isObject(data) && isObject(data.context) ? data.context.cwd : undefined
    return typeof cwd === 'string' ? [{ type: 'session', sessionId, cwd, agent: COPILOT_AGENT }] : null
  }
  // Helpers have an ID of their own. What they do inside isn't the agent's own work.
  if (type === 'subagent.completed' && isObject(data) && typeof data.agentName === 'string' && typeof data.toolCallId === 'string' && hasTime(timestamp)) return [{ type: 'helper', sessionId, id: data.toolCallId, at: timestamp, agent: data.agentName }]
  if (type === 'tool.execution_start' && agentId === undefined && isObject(data) && CHANGING.includes(String(data.toolName)) && hasTime(timestamp)) return [{ type: 'change', sessionId, at: timestamp }]
  if (type !== 'user.message' && type !== 'assistant.message') return []
  if (!isObject(data) || typeof data.content !== 'string' || typeof timestamp !== 'string' || Number.isNaN(Date.parse(timestamp))) return null
  const text = data.content.trim()
  // Helper agents have an ID of their own. What they say is for the agent that asked them.
  if (agentId !== undefined || data.parentToolCallId !== undefined || text === '') return []
  const base = { sessionId, recordId: `${sessionId}:${String(id)}`, at: timestamp, text }
  if (type === 'user.message') return isFromUser(data) ? [{ type: 'copilotPrompt', personId, ...base, outgoingId: typeof data.clientTurnId === 'string' ? data.clientTurnId : null }] : []
  return [...stepsEvent(text, base), ...(isFinal(data) ? [{ type: 'closing' as const, ...base }] : [])]
}

/** Turns new lines of a Copilot session file into the few facts EverTower needs. */
export function parseCopilotLines(lines: string[], sessionId: string, personId: string): { events: RawEvent[]; problems: number } {
  const parsed = lines.filter((l) => l.trim() !== '').map((line): RawEvent[] | null => {
    try {
      const event: unknown = JSON.parse(line)
      return isObject(event) ? parseEvent(event, sessionId, personId) : null
    } catch {
      return null
    }
  })
  return { events: parsed.flatMap((e) => e ?? []), problems: parsed.filter((e) => e === null).length }
}
