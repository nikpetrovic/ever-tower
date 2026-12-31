import { expect, it } from 'vitest'
import { parseCopilotLines } from '../../src/server/copilot.ts'
import { parsePiLines } from '../../src/server/pi.ts'
import { parseLine } from '../../src/server/transcript.ts'

const AT = '2026-12-31T10:00:00.000Z'
const TEXT = 'Going on.\n\n```steps\n[x] Read\n[>] Build\n```'
const steps = [{ text: 'Read', mark: 'done' }, { text: 'Build', mark: 'now' }]

it('sees the steps in the middle of the work in Claude Code, but not those of a subagent', () => {
  const line = (o: object) => JSON.stringify({ type: 'assistant', sessionId: 's', uuid: 'r', timestamp: AT, message: { stop_reason: 'tool_use', content: [{ type: 'text', text: TEXT }] }, ...o })
  expect(parseLine(line({})).events).toEqual([{ type: 'steps', sessionId: 's', recordId: 'r', at: AT, steps }])
  expect(parseLine(line({ isSidechain: true })).events).toEqual([])
})
it('sees them in pi, also when a file is changed with them', () => {
  const line = (name: string) => JSON.stringify({ type: 'message', id: 'r', timestamp: AT, message: { role: 'assistant', stopReason: 'toolUse', content: [{ type: 'text', text: TEXT }, { type: 'toolCall', name }] } })
  expect(parsePiLines([line('read')], 's', 'max').events).toEqual([{ type: 'steps', sessionId: 's', recordId: 's:r', at: AT, steps }])
  expect(parsePiLines([line('edit')], 's', 'max').events.map((e) => e.type)).toEqual(['steps', 'change'])
})
it('sees them in Copilot, but not those of a helper', () => {
  const line = (o: object) => JSON.stringify({ type: 'assistant.message', id: 'r', timestamp: AT, data: { content: TEXT, toolRequests: [{}] }, ...o })
  expect(parseCopilotLines([line({})], 's', 'max').events).toEqual([{ type: 'steps', sessionId: 's', recordId: 's:r', at: AT, steps }])
  expect(parseCopilotLines([line({ agentId: 'h' })], 's', 'max').events).toEqual([])
})
