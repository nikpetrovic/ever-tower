import { stepsIn } from '../shared/steps.ts'
import type { TaskStep } from '../shared/steps.ts'

/** Turns one line of a Claude Code transcript into the few facts ever-tower needs. */
export type RawEvent =
  | { type: 'session'; sessionId: string; cwd?: string; agent?: string; name?: string }
  | { type: 'subagent'; sessionId: string; ids: string[] }
  /** The agent has started another one, with the instructions of `agent`. */
  | { type: 'helper'; sessionId: string; id: string; at: string; agent: string }
  /** The agent has changed a file. */
  | { type: 'change'; sessionId: string; at: string }
  /** The agent has written down the steps of its task, also in the middle of its work. */
  | { type: 'steps'; sessionId: string; recordId: string; at: string; steps: TaskStep[] }
  | { type: 'sent'; sessionId: string; toolUseId: string; at: string; to: string; text: string; summary: string | null }
  | { type: 'sentResult'; sessionId: string; toolUseId: string; ok: boolean; msgId: string | null }
  | { type: 'received'; sessionId: string; recordId: string; at: string; msgId: string | null; fromAddress: string; fromName: string | null; text: string }
  | { type: 'recap'; sessionId: string; recordId: string; at: string; text: string }
  | { type: 'closing'; sessionId: string; recordId: string; at: string; text: string }
  | { type: 'typed'; sessionId: string; at: string }
  /** In pi, a message from EverTower looks the same as one the user typed there. */
  | { type: 'piPrompt'; sessionId: string; recordId: string; personId: string; at: string; text: string }
  /** With the ID of the user's message, when it came from EverTower. */
  | { type: 'copilotPrompt'; sessionId: string; recordId: string; personId: string; at: string; text: string; outgoingId: string | null }
  | { type: 'inboxTouch'; sessionId: string; at: string; /** What was written, with the command around it. */ written?: string }

/** For any tool: the steps in what an agent has written, if there are any. */
export function stepsEvent(text: string, { sessionId, recordId, at }: { sessionId: string; recordId: string; at: string }): RawEvent[] {
  const steps = stepsIn(text)
  return steps ? [{ type: 'steps', sessionId, recordId, at, steps }] : []
}

export interface ParseResult {
  events: RawEvent[]
  problem: string | null
}

type Json = Record<string, unknown>
interface Context { sessionId: string; at: string; recordId: string; cwd: string }

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)
const nothing: ParseResult = { events: [], problem: null }
const problem = (text: string): ParseResult => ({ events: [], problem: text })
const one = (event: RawEvent): ParseResult => ({ events: [event], problem: null })

const NAME_FIELDS: Record<string, string> = { 'agent-name': 'agentName', 'custom-title': 'customTitle', 'ai-title': 'aiTitle' }
const CHANGING = ['Edit', 'Write', 'NotebookEdit']
const WRITE_COMMAND = />\s*["']?[^\s"'|;&]*inbox\.md|\bsed\s+-i|\btee\b|\b(python3?|perl|node)\b/

function writesInbox(name: string, input: Json, cwd: string): boolean {
  const where = `${cwd}/ ${JSON.stringify(input)}`
  if (!where.includes('.claude/liaison') || !where.includes('inbox.md')) return false
  if (name === 'Edit' || name === 'Write') return true
  return name === 'Bash' && WRITE_COMMAND.test(String(input.command))
}

function parseToolUse(block: Json, c: Context): ParseResult {
  const input = isObject(block.input) ? block.input : {}
  const name = String(block.name)
  if (name === 'SendMessage') {
    const to = str(input.to)
    const toolUseId = str(block.id)
    if (!to || !toolUseId || input.message === undefined) return problem('A sent message has an unknown format')
    const text = typeof input.message === 'string' ? input.message : JSON.stringify(input.message)
    return one({ type: 'sent', sessionId: c.sessionId, toolUseId, at: c.at, to, text, summary: str(input.summary) })
  }
  if (name === 'Agent') {
    const [id, agent] = [str(block.id), str(input.subagent_type)]
    return { events: [...(str(input.name) ? [{ type: 'subagent' as const, sessionId: c.sessionId, ids: [String(input.name)] }] : []), ...(id && agent ? [{ type: 'helper' as const, sessionId: c.sessionId, id, at: c.at, agent }] : [])], problem: null }
  }
  if (writesInbox(name, input, c.cwd)) {
    const written = Object.values(input).filter((v) => typeof v === 'string').join('\n')
    return one({ type: 'inboxTouch', sessionId: c.sessionId, at: c.at, written })
  }
  return CHANGING.includes(name) ? one({ type: 'change', sessionId: c.sessionId, at: c.at }) : nothing
}

function parseToolResult(block: Json, result: unknown, c: Context): ParseResult {
  const details = isObject(result) ? result : {}
  const toolUseId = str(block.tool_use_id)
  if (!toolUseId) return nothing
  const events: RawEvent[] = [{
    type: 'sentResult', sessionId: c.sessionId, toolUseId,
    ok: block.is_error !== true && details.success !== false,
    msgId: str(details.msg_id),
  }]
  const agentId = str(details.agentId)
  if (agentId) events.push({ type: 'subagent', sessionId: c.sessionId, ids: [agentId] })
  return { events, problem: null }
}

function parsePeer(origin: unknown, c: Context): ParseResult {
  if (!isObject(origin) || origin.kind !== 'peer') return nothing
  if ('senderTaskId' in origin || 'handback' in origin) return nothing
  const fromAddress = str(origin.from)
  if (typeof origin.body !== 'string' || !fromAddress) return problem('A received message has an unknown format')
  return one({
    type: 'received', sessionId: c.sessionId, recordId: c.recordId, at: c.at,
    msgId: str(origin.msg_id), fromAddress, fromName: str(origin.name), text: origin.body,
  })
}

function blocksOf(record: Json, type: string): Json[] {
  const content = isObject(record.message) ? record.message.content : null
  return Array.isArray(content) ? content.filter((b): b is Json => isObject(b) && b.type === type) : []
}

/** The last text of a turn, which the user sees in the console. */
function parseClosing(record: Json, c: Context): ParseResult[] {
  const isLast = isObject(record.message) && record.message.stop_reason === 'end_turn'
  if (!isLast || record.isSidechain === true || record.isApiErrorMessage === true) return []
  const text = blocksOf(record, 'text').map((b) => str(b.text)?.trim()).filter(Boolean).join('\n\n')
  return text ? [one({ type: 'closing', sessionId: c.sessionId, recordId: c.recordId, at: c.at, text })] : []
}

/** What a subagent writes isn't the agent's own list. */
const parseSteps = (record: Json, c: Context): ParseResult[] =>
  record.isSidechain === true ? [] : stepsEvent(blocksOf(record, 'text').map((b) => str(b.text) ?? '').join('\n\n'), c).map(one)

const parseTyped = (origin: unknown, c: Context): ParseResult =>
  isObject(origin) && origin.kind === 'human' ? one({ type: 'typed', sessionId: c.sessionId, at: c.at }) : nothing

function parseByType(record: Json, c: Context): ParseResult[] {
  switch (record.type) {
    case 'assistant':
      return [...blocksOf(record, 'tool_use').map((b) => parseToolUse(b, c)), ...parseSteps(record, c), ...parseClosing(record, c)]
    case 'user':
      return [parsePeer(record.origin, c), parseTyped(record.origin, c), ...blocksOf(record, 'tool_result').map((b) => parseToolResult(b, record.toolUseResult, c))]
    case 'attachment': {
      // Messages that arrive while the agent is busy are stored only here.
      const a = record.attachment
      return isObject(a) && a.type === 'queued_command' ? [parsePeer(a.origin, c), parseTyped(a.origin, c)] : []
    }
    case 'system': {
      const text = record.subtype === 'away_summary' ? str(record.content) : null
      return text ? [one({ type: 'recap', sessionId: c.sessionId, recordId: c.recordId, at: c.at, text })] : []
    }
    default:
      return []
  }
}

function sessionFacts(record: Json, sessionId: string): RawEvent[] {
  const cwd = str(record.cwd)
  const agent = record.type === 'agent-setting' ? str(record.agentSetting) : null
  const name = str(record[NAME_FIELDS[String(record.type)] ?? ''])
  if (!cwd && !agent && !name) return []
  return [{ type: 'session', sessionId, ...(cwd && { cwd }), ...(agent && { agent }), ...(name && { name }) }]
}

export function parseLine(line: string): ParseResult {
  if (line.trim() === '') return nothing
  let record: unknown
  try {
    record = JSON.parse(line)
  } catch {
    return problem('A transcript line is not valid JSON')
  }
  if (!isObject(record)) return nothing
  const sessionId = str(record.sessionId)
  if (!sessionId) return nothing
  const context = { sessionId, at: str(record.timestamp) ?? '', recordId: str(record.uuid) ?? '', cwd: str(record.cwd) ?? '' }
  const hasTime = !Number.isNaN(Date.parse(context.at))
  // Without a time an event has no place in the feed, and the page couldn't show it.
  const results = parseByType(record, context).map((r) => (hasTime || !r.events.some((e) => 'at' in e) ? r : problem('A record has no valid time')))
  return {
    events: [...sessionFacts(record, sessionId), ...results.flatMap((r) => r.events)],
    problem: results.find((r) => r.problem)?.problem ?? null,
  }
}

/** First sentence of a recap, without Claude Code's hint about turning recaps off. */
export function shortUpdate(recap: string): string {
  const text = recap.replace(/\s*\([^()]*recaps[^()]*\)\s*$/, '').trim()
  const end = /[.!?](?=\s+[A-Z(])/.exec(text)
  return end ? text.slice(0, end.index + 1) : text
}
