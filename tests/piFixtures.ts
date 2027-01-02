/** Invented pi session entries. Never paste real session content here. */
import { randomBytes } from 'node:crypto'
import type { PiSession } from '../src/server/piLink.ts'

/** An open session as the add-on reports it. */
export const open = (sessionId: string, cwd: string, o: Partial<PiSession> = {}): PiSession =>
  ({ sessionId, cwd, name: null, busy: false, takesRoles: true, tools: ['read', 'bash', 'edit', 'write', 'grep', 'find', 'ls', 'web_search', 'fetch_content'], role: null, guard: { version: 1, rules: { projects: [], own: [] }, safeGuard: true }, ...o })

const line = (entry: object) => JSON.stringify(entry)
const START = '2026-01-02T10:00:00.000Z'
export const header = (id = 'p1', o: { cwd?: string; at?: string; parentSession?: string } = {}) =>
  line({ type: 'session', version: 3, id, timestamp: o.at ?? START, cwd: o.cwd ?? '/x', ...(o.parentSession && { parentSession: o.parentSession }) })
const message = (content: object, at: string, id = randomBytes(4).toString('hex')) => line({ type: 'message', id, parentId: null, timestamp: at, message: content })
export const prompt = (text: string, at = START) => message({ role: 'user', content: [{ type: 'text', text }] }, at)
export const answer = (text: string, o: { at?: string; id?: string; stop?: string } = {}) =>
  message({ role: 'assistant', content: [{ type: 'thinking', thinking: 'hidden' }, { type: 'text', text }], stopReason: o.stop ?? 'stop' }, o.at ?? START, o.id)
