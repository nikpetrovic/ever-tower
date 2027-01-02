import { readdir } from 'node:fs/promises'
import { connect } from 'node:net'
import { join } from 'node:path'
import { z } from 'zod'
import { LONGEST_LETTER } from '../shared/letter.ts'
import type { Tool } from '../shared/tools.ts'
import type { SendOutcome } from './courier.ts'

/** What both add-ons tell about an open session: `pi/ever-tower.ts` and `copilot/ever-tower/extension.mjs`. */
export interface AddOnSession { sessionId: string; cwd: string; name: string | null; busy: boolean; /** The process of Claude Code it belongs to. */ parent?: number; /** A question is open on its screen. Not known in pi. */ waiting?: boolean; /** Only in Copilot: the role that is active. Null for none, missing for an older add-on. */ active?: ActiveRole | null; /** Only in Copilot: the tools the session really has now. Null when it doesn't know yet, missing for an older add-on. */ available?: string[] | null; /** What the agent wants to send to colleagues. Missing for an older add-on. */ letters?: { id: string; to: string; text: string }[] }
/** What the agent is told about its message. */
export interface Verdict { ok: boolean; text: string }
/** What Copilot says about a role: the file it comes from, and the tools it allows. Null tools means no limits. */
export interface ActiveRole { name: string; path: string | null; tools: string[] | null }
/** Only pi takes roles. */
export interface PiSession extends AddOnSession {
  /** False for an older add-on. */
  takesRoles: boolean
  /** Everything the session could use, also what is switched off. */
  tools: string[]
  /** The role that is applied. */
  role: { name: string; print: string } | null
  /** The prints of the helpers it can start. Missing for an older add-on. */
  helpers?: string[]
  /** What watches over the agent there. Missing for an older add-on. */
  guard?: Guard
}
/** `rules` are the projects it knows, and null until EverTower has told them. `safeGuard` says whether the user's own add-on was there at the start. */
export interface Guard { version: number; rules: GuardRules | null; safeGuard: boolean }
/** The folders of all projects, and those of them that the agent may change besides the one of its session. */
export interface GuardRules { projects: string[]; own: string[] }
/** What the add-on applies. `print` stands for the exact instructions and tools. Null tools means no limits. */
export interface PiRole { name: string; print: string; text: string; tools: string[] | null }
export interface PiMessage { id: string; text: string; urgent: boolean; /** From another agent, so pi only lets it read and answer. */ colleague?: true }
export type PiLink = ReturnType<typeof createPiLink>

const TIME_LIMIT_MS = 1000
const LONGEST_ANSWER = 250_000

const statusAnswer = z.object({ ok: z.literal(true), sessionId: z.string().min(1), cwd: z.string(), name: z.string().nullable(), busy: z.boolean(), parent: z.number().int().positive().optional(), waiting: z.boolean().optional(), agent: z.object({ name: z.string(), path: z.string().nullable(), tools: z.array(z.string()).nullable() }).nullable().optional(), tools: z.array(z.string()).optional(), available: z.array(z.string()).nullable().optional(), role: z.object({ name: z.string(), print: z.string() }).nullable().optional(), helpers: z.array(z.string()).optional(), guard: z.object({ version: z.number(), rules: z.object({ projects: z.array(z.string()), own: z.array(z.string()) }).nullable(), safeGuard: z.boolean() }).optional(), letters: z.array(z.object({ id: z.uuid(), to: z.string().max(200), text: z.string().min(1).max(LONGEST_LETTER) })).max(5).optional() })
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

const LONGEST_NAME = 60
/** Until Copilot has found a title, a session is named after the whole first message. */
function shortName(name: string | null): string | null {
  const line = name?.trim().split('\n')[0]!.trim()
  if (!line) return null
  return line.length > LONGEST_NAME ? `${line.slice(0, LONGEST_NAME - 1).trimEnd()}…` : line
}

export function createPiLink(dir: string, timeLimit = TIME_LIMIT_MS, tool: Tool = 'pi') {
  const program = { pi: 'pi', copilot: 'Copilot', claude: 'Claude Code' }[tool]
  const closed = `This ${program} session is no longer open.`
  /** Files of closed or broken sessions don't answer, and are left out. */
  const open = async (): Promise<(PiSession & { path: string })[]> => {
    const files = await readdir(dir).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return []
      throw error
    })
    const found = await Promise.all(files.filter((f) => f.endsWith('.sock')).map(async (f) => {
      const path = join(dir, f)
      const { data } = statusAnswer.safeParse((await ask(path, { type: 'status' }, timeLimit)).answer)
      return data ? [{ sessionId: data.sessionId, cwd: data.cwd, name: shortName(data.name), busy: data.busy, ...(data.parent !== undefined && { parent: data.parent }), ...(data.waiting !== undefined && { waiting: data.waiting }), ...(data.agent !== undefined && { active: data.agent }), ...(data.available !== undefined && { available: data.available }), takesRoles: data.role !== undefined, tools: data.tools ?? [], role: data.role ?? null, ...(data.helpers && { helpers: data.helpers }), ...(data.guard && { guard: data.guard }), ...(data.letters && { letters: data.letters }), path }] : []
    }))
    return found.flat()
  }
  const tell = async (sessionId: string, question: object): Promise<boolean> => {
    const session = (await open()).find((s) => s.sessionId === sessionId)
    return session !== undefined && sendAnswer.safeParse((await ask(session.path, { ...question, sessionId }, timeLimit)).answer).data?.ok === true
  }
  return {
    list: async (): Promise<PiSession[]> => (await open()).map(({ path, ...session }) => session),
    /** Applies a role, or takes it away with null. True when the add-on has done it. */
    setRole: (sessionId: string, role: PiRole | null): Promise<boolean> => tell(sessionId, { type: 'role', role }),
    /** Says which helpers a worker can start. */
    setHelpers: (sessionId: string, helpers: PiRole[]): Promise<boolean> => tell(sessionId, { type: 'helpers', helpers }),
    /** Says which projects there are, so that the add-on asks before the agent changes another one. */
    setGuard: (sessionId: string, rules: GuardRules): Promise<boolean> => tell(sessionId, { type: 'guard', rules }),
    /** Says what became of a message to a colleague. */
    answer: (sessionId: string, id: string, verdict: Verdict): Promise<boolean> => tell(sessionId, { type: 'verdict', id, ...verdict }),
    async send(sessionId: string, { id, text, urgent, colleague }: PiMessage): Promise<SendOutcome> {
      const session = (await open()).find((s) => s.sessionId === sessionId)
      if (!session) return { ok: false, reason: closed, unknown: false }
      // An older add-on doesn't limit pi to reading, and pi asks nobody before it acts.
      if (colleague && tool === 'pi' && !session.letters) return { ok: false, reason: 'The add-on in this session is too old for messages from other agents.', unknown: false }
      const { asked, answer } = await ask(session.path, { type: 'message', sessionId, id, text, urgent, ...(colleague && { colleague }) }, timeLimit)
      const { data } = sendAnswer.safeParse(answer)
      if (data?.ok) return { ok: true, msgId: id, exact: true }
      if (data) return { ok: false, reason: data.error === 'other-session' ? `${program} has changed to another session.` : `${program} refused the message.`, unknown: false }
      return { ok: false, reason: asked ? `${program} did not answer. The message may or may not have arrived.` : closed, unknown: asked }
    },
  }
}
