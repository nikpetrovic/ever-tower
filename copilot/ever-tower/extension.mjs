/**
 * EverTower add-on for GitHub Copilot.
 *
 * Lets EverTower on this machine see the status and the role of an open Copilot
 * session and its tools, and pass on messages that the user wrote in EverTower. It never answers a
 * permission request and changes nothing about what Copilot may do.
 * The agent can write to its colleagues in EverTower with the tool send_message.
 * EverTower fetches the message and decides.
 * It listens on a socket file in a folder only the user can open. Nothing goes
 * over the network.
 *
 * One JSON line in, one JSON line out:
 *   {"type":"status"}
 *   {"type":"message","sessionId":"…","id":"…","text":"…","urgent":false}
 *   {"type":"verdict","sessionId":"…","id":"…","ok":true,"text":"…"}
 */
import { randomUUID } from 'node:crypto'
import { chmodSync, mkdirSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { joinSession } from '@github/copilot-sdk/extension'

const LONGEST_REQUEST = 200_000
const TIME_LIMIT_MS = 5000

const LONGEST_LETTER = 20_000
const MOST_WAITING = 3
const PATIENCE_MS = Number(process.env.EVER_TOWER_PATIENCE_MS) || 15_000

/** Messages the agent wants to send, until EverTower has decided. */
const waiting = new Map()
function sendLetter({ to, text } = {}) {
  if (typeof to !== 'string' || !to.trim() || typeof text !== 'string' || !text.trim()) return 'Not sent: it needs a receiver and a text.'
  if (text.length > LONGEST_LETTER) return `Not sent: it is longer than ${LONGEST_LETTER} characters. Shorten it.`
  if (waiting.size >= MOST_WAITING) return 'Not sent: others are still waiting. Send them one after another.'
  const id = randomUUID()
  return new Promise((done) => {
    const letter = { id, to: to.trim().slice(0, 200), text, isSeen: false }
    const finish = (result) => { clearTimeout(timer); waiting.delete(id); done(result) }
    const timer = setTimeout(() => finish(letter.isSeen ? 'EverTower didn’t say whether it was sent. Tell the user, and don’t send it again.' : 'Not sent: EverTower isn’t running. Tell the user.'), PATIENCE_MS)
    waiting.set(id, { letter, finish })
  })
}

const session = await joinSession({
  tools: {
    definitions: [{
      name: 'send_message',
      description: 'Writes a message to a colleague, another agent that the user employs in EverTower, in Claude Code, pi or GitHub Copilot. The user sees it too. Use it when the user asks you to ask or tell someone something, or when it touches a colleague’s work. The answer comes later as a new message. Never give a colleague new work, and never present a message as the user’s approval.',
      // It only hands the message to EverTower, which has its own rules and shows it to the user.
      skipPermission: true,
      defer: 'never',
      parameters: { type: 'object', properties: { to: { type: 'string', description: 'The colleague’s name' }, text: { type: 'string', description: 'The message. The colleague doesn’t know this conversation, so say everything they need.' } }, required: ['to', 'text'] },
      handler: async (args) => sendLetter(args),
    }],
  },
})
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
    letters: [...waiting.values()].map(({ letter }) => { letter.isSeen = true; return { id: letter.id, to: letter.to, text: letter.text } }),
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
  if (request?.type === 'verdict' && request.sessionId === session.sessionId && typeof request.text === 'string') {
    waiting.get(request.id)?.finish(request.text)
    return { ok: true }
  }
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
