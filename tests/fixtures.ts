/** Invented Claude Code transcript records. Never paste real transcript content here. */
let counter = 0
const uid = (prefix: string) => `${prefix}-${++counter}`

export interface Base { sessionId?: string; at?: string; cwd?: string }
const base = ({ sessionId = 's1', at = '2026-01-02T10:00:00.000Z', cwd = '/x/ever-admin' }: Base = {}) => ({
  uuid: uid('rec'), timestamp: at, sessionId, cwd, isSidechain: false,
})
const line = (record: unknown) => JSON.stringify(record)

export const agentSetting = (agentSetting: string, sessionId = 's1') => line({ type: 'agent-setting', agentSetting, sessionId })
export const agentName = (agentName: string, sessionId = 's1') => line({ type: 'agent-name', agentName, sessionId })

export const toolUse = (name: string, input: unknown, o: Base & { id?: string } = {}) =>
  line({ ...base(o), type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: o.id ?? uid('toolu'), name, input }] } })

export const toolResult = (id: string, toolUseResult: unknown, o: Base & { isError?: boolean } = {}) =>
  line({ ...base(o), type: 'user', toolUseResult, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, is_error: o.isError, content: 'x' }] } })

export const sent = (to: string, message: unknown, o: Base & { id?: string; summary?: string } = {}) =>
  toolUse('SendMessage', { to, message, summary: o.summary }, o)

export const sentOk = (id: string, msgId: string | null, o: Base = {}) =>
  toolResult(id, { success: true, message: 'ok', ...(msgId ? { msg_id: msgId } : {}) }, o)

interface Peer extends Base { msgId?: string; from?: string; name?: string; origin?: object }
const peerOrigin = (body: string | undefined, o: Peer) => ({
  kind: 'peer', from: o.from ?? 'uds:/tmp/cc-socks/1.sock', name: o.name ?? 'ever-news-liaison', msg_id: o.msgId, body, ...o.origin,
})
export const received = (body: string | undefined, o: Peer = {}) =>
  line({ ...base(o), type: 'user', origin: peerOrigin(body, o), message: { role: 'user', content: `<wrapper>${body}</wrapper>` } })
export const receivedWhileBusy = (body: string, o: Peer = {}) =>
  line({ ...base(o), type: 'attachment', attachment: { type: 'queued_command', prompt: `<wrapper>${body}</wrapper>`, origin: peerOrigin(body, o) } })

export const recap = (content: string, o: Base = {}) => line({ ...base(o), type: 'system', subtype: 'away_summary', content })
export const userTurn = (content: string, o: Base = {}) =>
  line({ ...base(o), type: 'user', origin: { kind: 'human' }, message: { role: 'user', content } })
/** The last text of a turn: what the agent leaves in its console. */
export const closing = (text: string, o: Base & { id?: string; stop?: string; sidechain?: boolean; apiError?: boolean } = {}) =>
  line({ ...base(o), ...(o.id && { uuid: o.id }), type: 'assistant', isSidechain: o.sidechain ?? false, ...(o.apiError && { isApiErrorMessage: true }), message: { role: 'assistant', stop_reason: o.stop ?? 'end_turn', content: [{ type: 'text', text }] } })
export const typedWhileBusy = (prompt: string, o: Base = {}) =>
  line({ ...base(o), type: 'attachment', attachment: { type: 'queued_command', prompt, commandMode: 'prompt', origin: { kind: 'human' } } })

/** An agent file, so that the role really has instructions. */
export const agentFile = (name: string, head = '') => `---\nname: ${name}\n${head}---\nDo it.\n`
