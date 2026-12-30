import { existsSync } from 'node:fs'
import type { Obstacle } from '../shared/types.ts'
import { HELPER_NAME } from './courier.ts'
import { parseAgents } from './status.ts'
import type { StartClaude } from './wake.ts'

export type Started = { ok: true; sessionId: string } | { ok: false; obstacle: Obstacle }
interface Work { name: string; path: string; /** Null for a worker. */ agent: string | null; /** Other folders they may read. */ addDirs?: string[] | undefined }
interface Deps { start: StartClaude; listAgents: () => Promise<string>; everyMs?: number; limitMs?: number }
export type Employer = ReturnType<typeof createEmployer>

const LOOK_EVERY_MS = 700
const LIMIT_MS = 30_000
const SESSION_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const PRINTED_ID = /backgrounded · ([0-9a-f]{8})\b/
/** They go into a command, so they must not look like an option. */
const SAFE_NAME = /^[\p{L}\p{N}]/u
/** Other programs can read commands, so this says nothing private. Without a text, the copy would keep the candidate's few tools. */
const EMPLOYED = 'You are employed now. Your session was restarted with all tools of your role, so what was said about missing tools no longer holds. Your assignment follows in the next message from EverTower. Reply only: I’m ready.'

const failed = (reason: string, ways: Obstacle['ways'] = []): Started & { ok: false } => ({ ok: false, obstacle: { reason, ways } })
const quote = (text: string) => `'${text.replaceAll("'", "'\\''")}'`
const why = (problem: string, { path, addDirs }: Work) => (/not trusted/i.test(problem)
  ? failed('Claude Code doesn’t know yet whether you trust this folder, so it starts nobody there.', [{ title: 'Answer its question once', steps: [
    { text: 'Run this in a terminal, and answer Claude Code’s question.', command: `cd ${quote(addDirs?.length && /added folder/i.test(problem) ? addDirs.find((d) => problem.includes(d)) ?? addDirs[0]! : path)} && claude` }, { text: 'Type /exit there, then try again here.' },
  ] }])
  : failed(`Claude Code couldn’t start the agent: ${problem}`))

/** Starts candidates, and gives them their whole role once they are employed. */
export function createEmployer({ start, listAgents, everyMs = LOOK_EVERY_MS, limitMs = LIMIT_MS }: Deps) {
  const list = async () => parseAgents(await listAgents())
  const until = async <T>(look: () => Promise<T | undefined>): Promise<T | undefined> => {
    const end = Date.now() + limitMs
    do {
      const found = await look()
      if (found !== undefined) return found
      await new Promise((done) => setTimeout(done, everyMs))
    } while (Date.now() < end)
    return undefined
  }
  /** Claude Code chooses the ID and prints only its beginning. */
  const begin = async (args: string[], work: Work, old?: string): Promise<Started> => {
    const { path } = work
    if (!existsSync(path)) return failed('The folder of this project no longer exists.')
    const { problem, output } = await start(args, path)
    if (problem) return why(problem, work)
    const id = PRINTED_ID.exec(output)?.[1]
    if (!id || old?.startsWith(id)) return failed('Claude Code didn’t say which session it has started. It may have changed.')
    const sessionId = await until(async () => (await list()).find((a) => a.attachId === id && SESSION_ID.test(a.sessionId))?.sessionId)
    return sessionId ? { ok: true, sessionId } : failed('Claude Code has started the agent, but it didn’t appear in time.')
  }
  const optionsOf = ({ agent, addDirs }: Work) => [...(addDirs?.length ? ['--add-dir', ...addDirs] : []), ...(agent ? ['--agent', agent] : [])]
  /** Null when the session is closed. Stops nothing but this session. */
  const stop = async (sessionId: string): Promise<Obstacle | null> => {
    const find = async () => (await list()).find((a) => a.sessionId === sessionId && a.status !== 'offline')
    const session = await find()
    if (!session) return null
    if (!session.attachId) return { reason: 'This session is open in a terminal.', ways: [{ title: 'Close it first', steps: [{ text: 'Type /exit in its console, then try again.' }] }] }
    const { problem } = await start(['stop', session.attachId], process.cwd())
    if (problem) return { reason: `Claude Code couldn’t end the session: ${problem}`, ways: [] }
    return await until(async () => (await find() ? undefined : true)) ? null : { reason: 'The session didn’t end in time. Try again in a moment.', ways: [] }
  }
  const safely = async (work: () => Promise<Started>): Promise<Started> => {
    try {
      return await work()
    } catch (error) {
      return failed(error instanceof Error ? error.message : String(error))
    }
  }
  return {
    /** Candidates who are being employed or ended at this moment. They get no messages. */
    busy: new Set<string>(),
    stop,
    sessionsNamed: async (name: string): Promise<string[]> => (await list()).filter((a) => a.name === name).map((a) => a.sessionId),
    /** Ends what is left of a start that nobody knows about. Gives the sessions it has ended. */
    endLeftovers: async ({ name, path }: Pick<Work, 'name' | 'path'>, isKnown: (sessionId: string) => boolean): Promise<string[]> => {
      const left = (await list()).filter((a) => a.name === name && a.cwd === path && a.attachId && a.status !== 'offline' && !isKnown(a.sessionId))
      const ended = await Promise.all(left.map(async (a) => ((await stop(a.sessionId)) ? [] : [a.sessionId])))
      return ended.flat()
    },
    /** With nothing but the tools that read files. */
    meet: (work: Work & { tools: string[] }): Promise<Started> => safely(async () => {
      const { name, tools } = work
      if (!SAFE_NAME.test(name) || name === HELPER_NAME) return failed('The name has to start with a letter, and can’t be “EverTower”.')
      if ((await list()).some((a) => a.name === name && a.status !== 'offline')) return failed(`An open session is already called ${name}. Please choose another name.`)
      return begin(['--bg', '--name', name, ...optionsOf(work), '--tools', tools.join(','), '--strict-mcp-config'], work)
    }),
    /** The old session keeps its limits, so this makes a copy that remembers everything. */
    employ: (work: Work & { sessionId: string }): Promise<Started> => safely(async () => {
      const { sessionId, name } = work
      if (!SESSION_ID.test(sessionId) || !SAFE_NAME.test(name)) return failed('The session of this candidate is unknown.')
      const all = await list()
      if (all.some((a) => a.name === name && a.sessionId !== sessionId && a.status !== 'offline')) return failed(`Another open session is called ${name} too. Close it or rename it, then try again.`)
      const status = all.find((a) => a.sessionId === sessionId)?.status
      if (status === 'working' || status === 'waiting') return failed(`${name} is still busy. Try again when the answer is there.`)
      const obstacle = await stop(sessionId)
      if (obstacle) return { ok: false, obstacle }
      return begin(['--bg', '--resume', sessionId, '--name', name, ...optionsOf(work), '--system-prompt-snapshot', 'off', '--', EMPLOYED], work, sessionId)
    }),
  }
}
