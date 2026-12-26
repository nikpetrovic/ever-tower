/** Invented Copilot session events. Never paste real session content here. */
import { randomUUID } from 'node:crypto'

const START = '2026-01-02T10:00:00.000Z'
export const event = (type: string, data: object, o: { at?: string; id?: string; agentId?: string } = {}) =>
  JSON.stringify({ type, id: o.id ?? randomUUID(), timestamp: o.at ?? START, parentId: null, ...(o.agentId && { agentId: o.agentId }), data })
export const start = (sessionId: string, cwd: string) => event('session.start', { sessionId, context: { cwd } })
export const prompt = (content: string, o: { at?: string; clientTurnId?: string; source?: string; agentId?: string } = {}) =>
  event('user.message', { content, messageId: randomUUID(), ...(o.clientTurnId && { clientTurnId: o.clientTurnId }), ...(o.source && { source: o.source }) }, o)
export const answer = (content: string, o: { at?: string; id?: string; agentId?: string; data?: object } = {}) =>
  event('assistant.message', { content, toolRequests: [], phase: 'final_answer', ...o.data }, o)
