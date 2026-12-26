/**
 * EverTower add-on for pi.
 *
 * Lets EverTower on this machine see the status of an open pi session and pass
 * on messages that the user wrote in EverTower. It also applies the role that
 * the user gave this session there: its instructions, and only its tools.
 * It listens on a socket file in a folder only the user can open. Nothing goes
 * over the network.
 *
 * One JSON line in, one JSON line out:
 *   {"type":"status"}
 *   {"type":"message","sessionId":"…","id":"…","text":"…","urgent":false}
 *   {"type":"role","sessionId":"…","role":{"name":"…","print":"…","text":"…","tools":["read"]}}
 */
import { chmodSync, mkdirSync, rmSync } from 'node:fs'
import { createServer, type Server, type Socket } from 'node:net'
import { homedir } from 'node:os'
import { join } from 'node:path'

/** The few parts of pi that are used here, so that the file needs nothing installed. */
interface Context {
  cwd: string
  hasUI: boolean
  isIdle: () => boolean
  ui: { notify: (text: string, kind: 'warning') => void }
  sessionManager: { getSessionId: () => string; getSessionName: () => string | undefined; getEntries: () => { type: string; customType?: string; data?: unknown }[] }
}
interface TurnEvent { systemPromptOptions: { sections?: Record<string, string> } }
interface Pi {
  on: {
    (event: 'session_start' | 'session_shutdown', handler: (event: unknown, ctx: Context) => void): void
    (event: 'before_agent_start', handler: (event: TurnEvent) => void): void
    (event: 'tool_call', handler: (event: { toolName: string }) => { block: true; reason: string } | undefined): void
  }
  appendEntry: (customType: string, data: object) => void
  getAllTools: () => { name: string }[]
  getActiveTools: () => string[]
  setActiveTools: (names: string[]) => void
  sendUserMessage: (text: string, options: { deliverAs: 'steer' | 'followUp' }) => void
}

/** `print` tells EverTower which version of the role this is. Without `tools` everything is allowed. */
interface Role { name: string; print: string; text: string; tools: string[] | null }

const ROLE_ENTRY = 'ever-tower-role'
const LONGEST_REQUEST = 200_000
const TIME_LIMIT_MS = 5000

const isRole = (r: Partial<Role> | null | undefined): r is Role =>
  typeof r?.name === 'string' && typeof r.print === 'string' && typeof r.text === 'string' && (r.tools === null || (Array.isArray(r.tools) && r.tools.every((t) => typeof t === 'string')))

export default function (pi: Pi): void {
  let server: Server | null = null
  let path = ''
  const seen = new Set<string>()
  let role: Role | null = null
  /** The tools from before the role. */
  let toolsBefore: string[] | null = null

  const limitTools = () => {
    if (!role?.tools) return
    toolsBefore ??= pi.getActiveTools()
    pi.setActiveTools(role.tools)
  }
  const setRole = (next: Role | null) => {
    if (toolsBefore) pi.setActiveTools(toolsBefore)
    if (!next?.tools) toolsBefore = null
    role = next
    limitTools()
  }
  /**
   * Brings back the last role of this very session. A copy of the session has its entries too, but is nobody yet.
   * pi remembers the limited tools as if they were the usual ones, so the usual ones are saved with the role.
   */
  const restore = ({ sessionManager }: Context) => {
    const last = sessionManager.getEntries().filter((e) => e.type === 'custom' && e.customType === ROLE_ENTRY).at(-1)?.data as { sessionId?: string; role?: Role | null; before?: string[] | null } | undefined
    toolsBefore = Array.isArray(last?.before) ? last.before : null
    setRole(last?.sessionId === sessionManager.getSessionId() && isRole(last.role) ? last.role : null)
  }

  const answer = (line: string, ctx: Context): object => {
    const request = JSON.parse(line)
    if (request?.type === 'status') {
      return {
        ok: true,
        cwd: ctx.cwd,
        sessionId: ctx.sessionManager.getSessionId(),
        name: ctx.sessionManager.getSessionName() ?? null,
        busy: !ctx.isIdle(),
        tools: pi.getAllTools().map((t) => t.name),
        role: role && { name: role.name, print: role.print },
      }
    }
    if (request?.type === 'message') {
      const { sessionId, id, text, urgent } = request
      if (typeof id !== 'string' || typeof text !== 'string' || !text.trim()) return { ok: false, error: 'invalid' }
      if (sessionId !== ctx.sessionManager.getSessionId()) return { ok: false, error: 'other-session' }
      if (seen.has(id)) return { ok: true, repeated: true }
      pi.sendUserMessage(text, { deliverAs: urgent === true ? 'steer' : 'followUp' })
      seen.add(id)
      return { ok: true }
    }
    if (request?.type === 'role') {
      const sessionId = ctx.sessionManager.getSessionId()
      if (request.sessionId !== sessionId) return { ok: false, error: 'other-session' }
      if (request.role !== null && !isRole(request.role)) return { ok: false, error: 'invalid' }
      // Saved first, so that it is there again when the session is.
      const before = request.role?.tools ? toolsBefore ?? pi.getActiveTools() : null
      pi.appendEntry(ROLE_ENTRY, { sessionId, role: request.role, before })
      setRole(request.role)
      return { ok: true }
    }
    return { ok: false, error: 'unknown' }
  }

  const serve = (socket: Socket, ctx: Context) => {
    let input = ''
    socket.setEncoding('utf8')
    socket.setTimeout(TIME_LIMIT_MS, () => socket.destroy())
    socket.on('error', () => socket.destroy())
    socket.on('data', (part: string) => {
      input += part
      if (input.length > LONGEST_REQUEST) return socket.destroy()
      const end = input.indexOf('\n')
      if (end < 0) return
      const line = input.slice(0, end)
      input = ''
      let reply: object
      try {
        reply = answer(line, ctx)
      } catch {
        reply = { ok: false, error: 'failed' }
      }
      socket.end(JSON.stringify(reply) + '\n')
    })
  }

  const stop = () => {
    server?.close()
    server = null
    if (path) rmSync(path, { force: true })
  }

  pi.on('session_start', (_event, ctx) => {
    stop()
    restore(ctx)
    const folder = process.env.EVER_TOWER_PI_DIR ?? join(homedir(), '.ever-tower', 'pi')
    mkdirSync(folder, { recursive: true, mode: 0o700 })
    chmodSync(folder, 0o700)
    path = join(folder, `${process.pid}.sock`)
    rmSync(path, { force: true })
    server = createServer((socket) => serve(socket, ctx))
    server.on('error', () => {
      if (ctx.hasUI) ctx.ui.notify('EverTower could not connect to this session', 'warning')
    })
    server.listen(path, () => chmodSync(path, 0o600))
    server.unref()
  })

  pi.on('before_agent_start', ({ systemPromptOptions }) => {
    if (!role) return
    limitTools()
    systemPromptOptions.sections = { ...systemPromptOptions.sections, [ROLE_ENTRY]: role.text }
  })

  // Other add-ons can switch their tools on again, so every call is checked too.
  pi.on('tool_call', ({ toolName }) => (role?.tools && !role.tools.includes(toolName)
    ? { block: true, reason: `The role “${role.name}” doesn’t allow the tool ${toolName}.` }
    : undefined))

  pi.on('session_shutdown', stop)
}
