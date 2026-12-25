/**
 * EverTower add-on for pi.
 *
 * Lets EverTower on this machine see the status of an open pi session and pass
 * on messages that the user wrote in EverTower. It listens on a socket file in
 * a folder only the user can open. Nothing goes over the network.
 *
 * One JSON line in, one JSON line out:
 *   {"type":"status"}
 *   {"type":"message","sessionId":"…","id":"…","text":"…","urgent":false}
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
  sessionManager: { getSessionId: () => string; getSessionName: () => string | undefined }
}
interface Pi {
  on: (event: 'session_start' | 'session_shutdown', handler: (event: unknown, ctx: Context) => void) => void
  sendUserMessage: (text: string, options: { deliverAs: 'steer' | 'followUp' }) => void
}

const LONGEST_REQUEST = 200_000
const TIME_LIMIT_MS = 5000

export default function (pi: Pi): void {
  let server: Server | null = null
  let path = ''
  const seen = new Set<string>()

  const answer = (line: string, ctx: Context): object => {
    const request = JSON.parse(line)
    if (request?.type === 'status') {
      return {
        ok: true,
        cwd: ctx.cwd,
        sessionId: ctx.sessionManager.getSessionId(),
        name: ctx.sessionManager.getSessionName() ?? null,
        busy: !ctx.isIdle(),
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

  pi.on('session_shutdown', stop)
}
