import { existsSync } from 'node:fs'
import { basename, join } from 'node:path'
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

function parseMessage(entry: Json, message: Json, sessionId: string, personId: string): RawEvent | null {
  const text = textOf(message.content)
  const base = { sessionId, recordId: `${sessionId}:${String(entry.id)}`, at: String(entry.timestamp), text }
  if (message.role === 'user') return { type: 'piPrompt', personId, ...base }
  return message.role === 'assistant' && message.stopReason === 'stop' && text !== '' ? { type: 'closing', ...base } : null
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
    const event = time < newSince ? null : parseMessage(entry, entry.message, sessionId, personId)
    return event ? [event] : []
  })
  return { events, problems }
}
