import { existsSync } from 'node:fs'
import { basename, join } from 'node:path'
import { stepsEvent } from './transcript.ts'
import type { RawEvent } from './transcript.ts'

/** Marks pi's sessions among the others. */
export const PI_AGENT = 'pi'

type Json = Record<string, unknown>
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)

/** pi names a folder of sessions after the project's path. */
export const piFolderName = (path: string): string => `--${path.replace(/^[/\\]/, '').replace(/[/\\:]/g, '-')}--`

/** pi's own folder is usually `agent` in `~/.pi`. Either of the two can be named. */
export const piAgentDir = (dir: string): string => (!existsSync(join(dir, 'agent')) && ['sessions', 'settings.json', 'auth.json'].some((name) => existsSync(join(dir, name))) ? dir : join(dir, 'agent'))
export const piSessionsDir = (dir: string): string => join(piAgentDir(dir), 'sessions')

export const sessionIdOf = (file: string): string | null => /_([^_]+)\.jsonl$/.exec(basename(file))?.[1] ?? null

function textOf(content: unknown): string {
  if (typeof content === 'string') return content.trim()
  if (!Array.isArray(content)) return ''
  return content.map((b) => (isObject(b) && b.type === 'text' && typeof b.text === 'string' ? b.text.trim() : '')).filter(Boolean).join('\n\n')
}

const CHANGING = ['edit', 'write']

function parseMessage(entry: Json, message: Json, sessionId: string, personId: string): RawEvent[] {
  const text = textOf(message.content)
  const base = { sessionId, recordId: `${sessionId}:${String(entry.id)}`, at: String(entry.timestamp), text }
  if (message.role === 'user') return [{ type: 'piPrompt', personId, ...base }]
  if (message.role === 'toolResult') {
    // The add-on writes down who it was. What failed doesn't count.
    const agent = message.toolName === 'run_helper' && message.isError !== true && isObject(message.details) ? message.details.agent : null
    return typeof agent === 'string' ? [{ type: 'helper', sessionId, id: String(message.toolCallId), at: base.at, agent }] : []
  }
  if (message.role !== 'assistant') return []
  const steps = stepsEvent(text, base)
  if (Array.isArray(message.content) && message.content.some((b) => isObject(b) && b.type === 'toolCall' && CHANGING.includes(String(b.name)))) return [...steps, { type: 'change', sessionId, at: base.at }]
  return message.stopReason === 'stop' && text !== '' ? [...steps, { type: 'closing', ...base }] : steps
}

/** Turns new lines of a pi session file into the few facts ever-tower needs. */
export function parsePiLines(lines: string[], sessionId: string, personId: string): { events: RawEvent[]; problems: number } {
  let problems = 0
  // A fork begins with a copy of its parent's entries, which are known already.
  let newSince = 0
  const events = lines.filter((l) => l.trim() !== '').flatMap((line): RawEvent[] => {
    let entry: unknown
    try {
      entry = JSON.parse(line)
    } catch {
      problems++
      return []
    }
    if (!isObject(entry)) return []
    if (entry.type === 'session') {
      if (entry.parentSession) newSince = Date.parse(String(entry.timestamp)) || 0
      return typeof entry.cwd === 'string' ? [{ type: 'session', sessionId, cwd: entry.cwd, agent: PI_AGENT }] : []
    }
    if (entry.type !== 'message' || !isObject(entry.message)) return []
    const time = Date.parse(String(entry.timestamp))
    if (Number.isNaN(time)) {
      problems++
      return []
    }
    return time < newSince ? [] : parseMessage(entry, entry.message, sessionId, personId)
  })
  return { events, problems }
}
