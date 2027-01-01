import { execFile } from 'node:child_process'
import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { Employer } from './employ.ts'

const HELPER_ACTIVE_MS = 2 * 60_000
const LOOK_EVERY_MS = 300
const LIMIT_MS = 10_000
/** Claude Code starts every command this way, also one that goes on in the background. */
const RUNS_COMMAND = /\/shell-snapshots\//
/** The program itself, or the one that runs it. */
const IS_CLAUDE = /^(?:\S*\/)?(?:node\s+\S*\/)?claude(?:\s|$)/
const SAFE_ID = /^[\w-]+$/

export interface Process { pid: number; ppid: number; command: string }
export interface Seen { lastActive: string | null; /** Why it can't be closed now. */ blocked: string | null; cwd: string | null }
interface Listed { sessionId: string; pid: number; status: string; isBackground: boolean; cwd: string | null }
interface Deps {
  claudeDir: string
  listAgents: () => Promise<string>
  processes?: () => Promise<Process[]>
  kill?: (pid: number) => void
  /** Ends a session in the background. */ stop: Employer['stop']
  now?: () => number; everyMs?: number; limitMs?: number
}

export async function allProcesses(): Promise<Process[]> {
  const { stdout } = await promisify(execFile)('ps', ['-Ao', 'pid=,ppid=,command='], { maxBuffer: 10 * 1024 * 1024 })
  return stdout.split('\n').flatMap((line) => {
    const [, pid, ppid, command] = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line) ?? []
    return command === undefined ? [] : [{ pid: Number(pid), ppid: Number(ppid), command }]
  })
}

const listed = (json: string): Listed[] => (JSON.parse(json) as Record<string, unknown>[])
  .flatMap(({ sessionId, pid, status, kind, cwd }) => (typeof sessionId === 'string' && SAFE_ID.test(sessionId) && typeof pid === 'number'
    ? [{ sessionId, pid, status: String(status), isBackground: kind === 'background', cwd: typeof cwd === 'string' ? cwd : null }] : []))

/** Ends sessions of Claude Code that the user has chosen, and only when nothing goes on in them. */
export function createCloser({ claudeDir, listAgents, processes = allProcesses, kill = (pid) => { process.kill(pid, 'SIGTERM') }, stop, now = Date.now, everyMs = LOOK_EVERY_MS, limitMs = LIMIT_MS }: Deps) {
  const open = async () => listed(await listAgents())
  const changedAt = (file: string): number => statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0
  /** When something was last written, by the session itself and by its helpers. */
  const activityOf = (sessionId: string): { own: number; helpers: number } => {
    const projects = join(claudeDir, 'projects')
    const folders = statSync(projects, { throwIfNoEntry: false }) ? readdirSync(projects) : []
    const own = Math.max(0, ...folders.map((f) => changedAt(join(projects, f, `${sessionId}.jsonl`))))
    const helpers = folders.map((f) => join(projects, f, sessionId, 'subagents')).filter((dir) => statSync(dir, { throwIfNoEntry: false }))
      .flatMap((dir) => readdirSync(dir).filter((f) => f.endsWith('.jsonl')).map((f) => changedAt(join(dir, f))))
    return { own, helpers: Math.max(0, ...helpers) }
  }
  const obstacle = ({ sessionId, pid, status, isBackground }: Listed, all: Process[]): string | null => {
    if (status === 'busy') return 'It is working.'
    if (status === 'waiting') return 'It waits for you in its console. Answer there first.'
    if (status !== 'idle') return 'EverTower can’t tell whether it is working.'
    if (!isBackground && !IS_CLAUDE.test(all.find((p) => p.pid === pid)?.command ?? '')) return 'EverTower can’t tell which program it runs in. Type /exit in its terminal instead.'
    if (all.some((p) => p.ppid === pid && RUNS_COMMAND.test(p.command))) return 'A command is still running in it.'
    return now() - activityOf(sessionId).helpers < HELPER_ACTIVE_MS ? 'A helper was active in it a moment ago.' : null
  }
  return {
    /** What is known about every open session, by its ID. */
    look: async (): Promise<Map<string, Seen>> => {
      const [sessions, all] = await Promise.all([open(), processes()])
      return new Map(sessions.map((s) => {
        const { own, helpers } = activityOf(s.sessionId)
        const last = Math.max(own, helpers)
        return [s.sessionId, { lastActive: last > 0 ? new Date(last).toISOString() : null, blocked: obstacle(s, all), cwd: s.cwd }]
      }))
    },
    /** Null when it is closed, otherwise why not. Looks again right before, because a session can start working at any time. */
    close: async (sessionId: string): Promise<string | null> => {
      const [session, all] = await Promise.all([open().then((list) => list.find((s) => s.sessionId === sessionId)), processes()])
      if (!session) return null
      const problem = obstacle(session, all)
      if (problem) return problem
      if (session.isBackground) return (await stop(sessionId))?.reason ?? null
      try {
        kill(session.pid)
      } catch (error) {
        return `It couldn’t be closed: ${error instanceof Error ? error.message : String(error)}`
      }
      const end = Date.now() + limitMs
      do {
        await new Promise((done) => setTimeout(done, everyMs))
        if (!(await processes()).some((p) => p.pid === session.pid)) return null
      } while (Date.now() < end)
      return 'It didn’t end in time. Look at its terminal.'
    },
  }
}
export type Closer = ReturnType<typeof createCloser>
