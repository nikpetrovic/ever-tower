import { readdir } from 'node:fs/promises'
import { connect } from 'node:net'
import { join } from 'node:path'
import { z } from 'zod'
import type { SendOutcome } from './courier.ts'

/** Talks to the add-on in `pi/ever-tower.ts`, which runs inside every open pi session. */
export interface PiSession {
  sessionId: string; cwd: string; name: string | null; busy: boolean
  /** False for an older add-on. */
  takesRoles: boolean
  /** Everything the session could use, also what is switched off. */
  tools: string[]
  /** The role that is applied. */
  role: { name: string; print: string } | null
}
/** What the add-on applies. `print` stands for the exact instructions and tools. Null tools means no limits. */
export interface PiRole { name: string; print: string; text: string; tools: string[] | null }
export interface PiMessage { id: string; text: string; urgent: boolean }
export type PiLink = ReturnType<typeof createPiLink>

const TIME_LIMIT_MS = 1000
const LONGEST_ANSWER = 100_000

const statusAnswer = z.object({ ok: z.literal(true), sessionId: z.string().min(1), cwd: z.string(), name: z.string().nullable(), busy: z.boolean(), tools: z.array(z.string()).optional(), role: z.object({ name: z.string(), print: z.string() }).nullable().optional() })
const sendAnswer = z.object({ ok: z.boolean(), error: z.string().optional() })

/** One line there, one line back. `asked` tells whether the question may have arrived. */
function ask(path: string, question: object, timeLimit: number): Promise<{ asked: boolean; answer: unknown }> {
  return new Promise((done) => {
    let asked = false
    let input = ''
    const socket = connect(path)
    const finish = (answer: unknown = null) => {
      clearTimeout(timer)
      socket.destroy()
      done({ asked, answer })
    }
    const timer = setTimeout(finish, timeLimit)
    socket.setEncoding('utf8')
    socket.on('connect', () => { asked = true; socket.write(`${JSON.stringify(question)}\n`) })
    socket.on('error', () => finish())
    socket.on('close', () => finish())
    socket.on('data', (part: string) => {
      input += part
      const end = input.indexOf('\n')
      if (end < 0) return input.length > LONGEST_ANSWER ? finish() : undefined
      try {
        finish(JSON.parse(input.slice(0, end)))
      } catch {
        finish()
      }
    })
  })
}

export function createPiLink(dir: string, timeLimit = TIME_LIMIT_MS) {
  /** Files of closed or broken sessions don't answer, and are left out. */
  const open = async (): Promise<(PiSession & { path: string })[]> => {
    const files = await readdir(dir).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return []
      throw error
    })
    const found = await Promise.all(files.filter((f) => f.endsWith('.sock')).map(async (f) => {
      const path = join(dir, f)
      const { data } = statusAnswer.safeParse((await ask(path, { type: 'status' }, timeLimit)).answer)
      return data ? [{ sessionId: data.sessionId, cwd: data.cwd, name: data.name, busy: data.busy, takesRoles: data.role !== undefined, tools: data.tools ?? [], role: data.role ?? null, path }] : []
    }))
    return found.flat()
  }
  return {
    list: async (): Promise<PiSession[]> => (await open()).map(({ path, ...session }) => session),
    /** Applies a role, or takes it away with null. True when the add-on has done it. */
    async setRole(sessionId: string, role: PiRole | null): Promise<boolean> {
      const session = (await open()).find((s) => s.sessionId === sessionId)
      if (!session) return false
      return sendAnswer.safeParse((await ask(session.path, { type: 'role', sessionId, role }, timeLimit)).answer).data?.ok === true
    },
    async send(sessionId: string, { id, text, urgent }: PiMessage): Promise<SendOutcome> {
      const session = (await open()).find((s) => s.sessionId === sessionId)
      if (!session) return { ok: false, reason: 'This pi session is no longer open.', unknown: false }
      const { asked, answer } = await ask(session.path, { type: 'message', sessionId, id, text, urgent }, timeLimit)
      const { data } = sendAnswer.safeParse(answer)
      if (data?.ok) return { ok: true, msgId: id, exact: true }
      if (data) return { ok: false, reason: data.error === 'other-session' ? 'pi has changed to another session.' : 'pi refused the message.', unknown: false }
      return { ok: false, reason: asked ? 'pi did not answer. The message may or may not have arrived.' : 'This pi session is no longer open.', unknown: asked }
    },
  }
}
