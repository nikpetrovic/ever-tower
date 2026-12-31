/**
 * EverTower add-on for GitHub Copilot.
 *
 * Lets EverTower on this machine see the status and the role of an open Copilot
 * session and its tools, and pass on messages that the user wrote in EverTower. It never answers a
 * permission request and changes nothing about what Copilot may do.
 * It listens on a socket file in a folder only the user can open. Nothing goes
 * over the network.
 *
 * One JSON line in, one JSON line out:
 *   {"type":"status"}
 *   {"type":"message","sessionId":"…","id":"…","text":"…","urgent":false}
 */
import { chmodSync, mkdirSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { joinSession } from '@github/copilot-sdk/extension'

const LONGEST_REQUEST = 200_000
const TIME_LIMIT_MS = 5000

const session = await joinSession()
const seen = new Set()
/** Questions on Copilot's screen that wait for the user. */
const questions = new Set()
session.on('elicitation.requested', ({ data }) => { questions.add(data.requestId) })
session.on('elicitation.completed', ({ data }) => { questions.delete(data.requestId) })
session.on('user_input.requested', ({ data }) => { questions.add(data.requestId) })
session.on('user_input.completed', ({ data }) => { questions.delete(data.requestId) })
// Whatever was open is over by then, also when it was cancelled.
session.on('session.idle', () => { questions.clear() })

/** The role that is active now, with the file it comes from. Null for the standard agent, undefined when Copilot doesn't tell. */
async function activeAgent() {
  try {
    const { agent } = await session.rpc.agent.getCurrent()
    return agent && { name: agent.name, path: agent.path ?? null, tools: agent.tools ?? null }
  } catch {
    return undefined
  }
}

/** The tools the session really has now, whatever its role says. Null when Copilot doesn't know yet or doesn't tell. */
async function currentTools() {
  try {
    const { tools } = await session.rpc.tools.getCurrentMetadata()
    return tools && tools.map((t) => t.name)
  } catch {
    return null
  }
}

async function status() {
  const { metadata, name, permissions } = session.rpc
  const [activity, snapshot, title, pending, agent, tools] = await Promise.all([metadata.activity(), metadata.snapshot(), name.get(), permissions.pendingRequests(), activeAgent(), currentTools()])
  return {
    ok: true,
    cwd: snapshot.workingDirectory,
    sessionId: session.sessionId,
    name: title.name ?? null,
    busy: activity.hasActiveWork,
    waiting: questions.size > 0 || pending.items.length > 0,
    agent,
    available: tools,
  }
}

async function pass({ sessionId, id, text, urgent }) {
  if (typeof id !== 'string' || typeof text !== 'string' || !text.trim()) return { ok: false, error: 'invalid' }
  if (sessionId !== session.sessionId) return { ok: false, error: 'other-session' }
  if (seen.has(id)) return { ok: true, repeated: true }
  seen.add(id)
  try {
    // Copilot saves the ID with the message, so EverTower knows for sure that it has been read.
    await session.send({ prompt: text, mode: urgent === true ? 'immediate' : 'enqueue', clientTurnId: id })
  } catch (error) {
    seen.delete(id)
    throw error
  }
  return { ok: true }
}

async function answer(line) {
  const request = JSON.parse(line)
  if (request?.type === 'status') return status()
  if (request?.type === 'message') return pass(request)
  return { ok: false, error: 'unknown' }
}

function serve(socket) {
  let input = ''
  let isAsked = false
  socket.setEncoding('utf8')
  socket.setTimeout(TIME_LIMIT_MS, () => socket.destroy())
  socket.on('error', () => socket.destroy())
  socket.on('data', (part) => {
    if (isAsked) return
    input += part
    if (input.length > LONGEST_REQUEST) return socket.destroy()
    const end = input.indexOf('\n')
    if (end < 0) return
    isAsked = true
    void answer(input.slice(0, end)).catch(() => ({ ok: false, error: 'failed' })).then((reply) => socket.end(`${JSON.stringify(reply)}\n`))
  })
}

const folder = process.env.EVER_TOWER_COPILOT_DIR ?? join(homedir(), '.ever-tower', 'copilot')
mkdirSync(folder, { recursive: true, mode: 0o700 })
chmodSync(folder, 0o700)
const path = join(folder, `${process.pid}.sock`)
rmSync(path, { force: true })
const server = createServer(serve)
server.on('error', () => { void session.log('EverTower could not connect to this session', { level: 'warning' }) })
server.listen(path, () => chmodSync(path, 0o600))

const stop = () => { rmSync(path, { force: true }); process.exit(0) }
process.once('SIGTERM', stop)
process.once('SIGINT', stop)
process.once('exit', () => rmSync(path, { force: true }))
