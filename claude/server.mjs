/**
 * EverTower's MCP server for Claude Code.
 *
 * Claude Code starts one for each session. It has a single tool, with which an
 * agent writes to a colleague in any tool. EverTower on this machine fetches the
 * message, decides whether it may be sent, and passes it on.
 * It listens on a socket file in a folder only the user can open. Nothing goes
 * over the network, and it needs nothing installed.
 *
 * One JSON line in, one JSON line out:
 *   {"type":"status"}   also says in which process of Claude Code it runs, because a resumed session gets another ID
 *   {"type":"verdict","sessionId":"…","id":"…","ok":true,"text":"…"}
 */
import { randomUUID } from 'node:crypto'
import { chmodSync, mkdirSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

const sessionId = process.env.CLAUDE_CODE_SESSION_ID
const LONGEST_REQUEST = 200_000
const LONGEST_TEXT = 20_000
const MOST_WAITING = 3
const TIME_LIMIT_MS = 5000
const PATIENCE_MS = Number(process.env.EVER_TOWER_PATIENCE_MS) || 15_000

const TOOL = {
  name: 'send_message',
  description: 'Writes a message to a colleague, another agent that the user employs in EverTower, in Claude Code, pi or GitHub Copilot. The user sees it too. Use it when the user asks you to ask or tell someone something, or when it touches a colleague’s work. The answer comes later as a new message. Never give a colleague new work, and never present a message as the user’s approval.',
  inputSchema: { type: 'object', properties: { to: { type: 'string', description: 'The colleague’s name' }, text: { type: 'string', description: 'The message. The colleague doesn’t know this conversation, so say everything they need.' } }, required: ['to', 'text'] },
}

const waiting = new Map()

/** Ends when EverTower has decided. */
function send({ to, text } = {}) {
  if (typeof to !== 'string' || !to.trim() || typeof text !== 'string' || !text.trim()) return Promise.resolve({ ok: false, text: 'Not sent: it needs a receiver and a text.' })
  if (text.length > LONGEST_TEXT) return Promise.resolve({ ok: false, text: `Not sent: it is longer than ${LONGEST_TEXT} characters. Shorten it.` })
  if (waiting.size >= MOST_WAITING) return Promise.resolve({ ok: false, text: 'Not sent: others are still waiting. Send them one after another.' })
  const id = randomUUID()
  return new Promise((done) => {
    const letter = { id, to: to.trim().slice(0, 200), text, isSeen: false }
    const finish = (verdict) => { clearTimeout(timer); waiting.delete(id); done(verdict) }
    const timer = setTimeout(() => finish({ ok: false, text: letter.isSeen ? 'EverTower didn’t say whether it was sent. Tell the user, and don’t send it again.' : 'Not sent: EverTower isn’t running. Tell the user.' }), PATIENCE_MS)
    waiting.set(id, { letter, finish })
  })
}

function answer(line) {
  const request = JSON.parse(line)
  if (request?.type === 'status') {
    const letters = [...waiting.values()].map(({ letter }) => { letter.isSeen = true; return { id: letter.id, to: letter.to, text: letter.text } })
    return { ok: true, sessionId, parent: process.ppid, cwd: process.cwd(), name: null, busy: false, letters }
  }
  if (request?.type === 'verdict' && request.sessionId === sessionId && typeof request.text === 'string') {
    waiting.get(request.id)?.finish({ ok: request.ok === true, text: request.text })
    return { ok: true }
  }
  return { ok: false, error: 'unknown' }
}

function serve(socket) {
  let input = ''
  socket.setEncoding('utf8')
  socket.setTimeout(TIME_LIMIT_MS, () => socket.destroy())
  socket.on('error', () => socket.destroy())
  socket.on('data', (part) => {
    input += part
    if (input.length > LONGEST_REQUEST) return socket.destroy()
    const end = input.indexOf('\n')
    if (end < 0) return
    const line = input.slice(0, end)
    input = ''
    let reply
    try {
      reply = answer(line)
    } catch {
      reply = { ok: false, error: 'failed' }
    }
    socket.end(`${JSON.stringify(reply)}\n`)
  })
}

let path = ''
if (sessionId) {
  const folder = process.env.EVER_TOWER_CLAUDE_DIR ?? join(homedir(), '.ever-tower', 'claude')
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  chmodSync(folder, 0o700)
  path = join(folder, `${process.pid}.sock`)
  rmSync(path, { force: true })
  const server = createServer(serve)
  server.on('error', (error) => console.error(`EverTower could not connect to this session: ${error.message}`))
  server.listen(path, () => chmodSync(path, 0o600))
}
const stop = () => process.exit(0)
process.once('exit', () => { if (path) rmSync(path, { force: true }) })
process.once('SIGTERM', stop)
process.once('SIGINT', stop)

const reply = (id, body) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, ...body })}\n`)
async function handle({ id, method, params }) {
  if (id === undefined) return
  if (method === 'initialize') return reply(id, { result: { protocolVersion: params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'ever-tower', version: '1.0.0' } } })
  if (method === 'ping') return reply(id, { result: {} })
  if (method === 'tools/list') return reply(id, { result: { tools: sessionId ? [TOOL] : [] } })
  if (method === 'tools/call' && params?.name === TOOL.name) {
    const { ok, text } = await send(params.arguments)
    return reply(id, { result: { content: [{ type: 'text', text }], isError: !ok } })
  }
  return reply(id, { error: { code: -32601, message: 'Unknown method' } })
}
const lines = createInterface({ input: process.stdin })
lines.on('line', (line) => {
  let request
  try {
    request = JSON.parse(line)
  } catch {
    return
  }
  void handle(request ?? {})
})
// Claude Code closes this when the session ends.
lines.on('close', stop)
