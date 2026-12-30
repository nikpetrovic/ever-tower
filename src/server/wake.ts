import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { parseAgents } from './status.ts'

export type Woken = { ok: true; /** The session's name now. */ name: string } | { ok: false; reason: string }
export interface Sleeper { sessionId: string; cwd: string; /** Set for a candidate: only a listed session keeps the limits it was started with. */ onlyListed?: boolean; /** Other folders they may read. Claude Code forgets them when a session is resumed. */ addDirs?: string[] }
/** Runs Claude Code with these arguments in this folder. Gives the reason when it failed. */
export type RunClaude = (args: string[], cwd: string) => Promise<string | null>
/** The same, and also gives what it printed. */
export type StartClaude = (args: string[], cwd: string) => Promise<{ problem: string | null; output: string }>

interface Deps { run: RunClaude; listAgents: () => Promise<string>; everyMs?: number; limitMs?: number }

const LOOK_EVERY_MS = 700
const LIMIT_MS = 30_000
const START_LIMIT_MS = 20_000
/** Goes into a command, so it must not look like an option. */
const SESSION_ID = /^[0-9a-f][0-9a-f-]+$/i

const failed = (reason: string): Woken => ({ ok: false, reason: `The agent couldn’t be woken: ${reason}` })

/** Continues closed sessions in the background, with everything they remember. Never opens one twice. */
export function createWaker({ run, listAgents, everyMs = LOOK_EVERY_MS, limitMs = LIMIT_MS }: Deps): (sleeper: Sleeper) => Promise<Woken> {
  const underWay = new Map<string, Promise<Woken>>()
  const find = async (sessionId: string) => parseAgents(await listAgents()).find((a) => a.sessionId === sessionId)

  const wake = async ({ sessionId, cwd, onlyListed, addDirs = [] }: Sleeper): Promise<Woken> => {
    if (!SESSION_ID.test(sessionId)) return failed('its session is unknown.')
    const before = await find(sessionId)
    if (before && before.status !== 'offline') return { ok: true, name: before.name }
    // Without its folder, starting would fail with a misleading reason.
    if (!existsSync(cwd)) return failed('its folder no longer exists.')
    if (onlyListed && !before?.attachId) return failed('Claude Code no longer lists this session, so its limits would be lost. Choose “Don’t employ”, and meet someone new.')
    // A listed session keeps the settings it was started with, such as its agent.
    const problem = await run(before?.attachId ? ['respawn', before.attachId] : [...(addDirs.length > 0 ? ['--add-dir', ...addDirs] : []), '--bg', '--resume', sessionId], cwd)
    if (problem) return failed(problem)
    const end = Date.now() + limitMs
    while (Date.now() < end) {
      const now = await find(sessionId)
      if (now && now.status !== 'offline') return { ok: true, name: now.name }
      await new Promise((done) => setTimeout(done, everyMs))
    }
    return { ok: false, reason: 'The agent didn’t wake up in time.' }
  }

  return (sleeper) => {
    const { sessionId } = sleeper
    const running = underWay.get(sessionId)
    if (running) return running
    const work = wake(sleeper)
      .catch((error: unknown) => failed(error instanceof Error ? error.message : String(error)))
      .finally(() => underWay.delete(sessionId))
    underWay.set(sessionId, work)
    return work
  }
}

/** Starts Claude Code without a shell. */
export const startInFolder = (program = 'claude'): StartClaude => (args, cwd) => new Promise((resolve) => {
  execFile(program, args, { cwd, timeout: START_LIMIT_MS }, (error, output, stderr) => {
    // Never the message of the error: it repeats the whole command.
    const problem = error && (error.code === 'ENOENT' ? 'Claude Code was not found.' : stderr.trim().split('\n').at(-1) || 'Claude Code ended with an error.')
    resolve({ problem, output })
  })
})

export const runInFolder = (program?: string): RunClaude => {
  const start = startInFolder(program)
  return async (args, cwd) => (await start(args, cwd)).problem
}
