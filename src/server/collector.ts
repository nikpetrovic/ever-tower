import { readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import type { Console, Person, PersonState, RunningAgent, TowerEvent } from '../shared/types.ts'
import { repoForPath } from './config.ts'
import type { Config, RepoConfig } from './config.ts'
import { compareInbox } from './inbox.ts'
import { HELPER_NAME } from './courier.ts'
import { createJoiner } from './join.ts'
import { parsePiLines, piFolderName, sessionIdOf } from './pi.ts'
import type { PiSession } from './piLink.ts'
import type { Found } from './roster.ts'
import { combineStatus, parseAgents } from './status.ts'
import type { AgentSession } from './status.ts'
import type { Store } from './store.ts'
import { readNewLines } from './tail.ts'
import { parseLine } from './transcript.ts'

const FILES_EVERY_MS = 1000
const STATUS_EVERY_MS = 2000

interface Deps { config: Config; store: Store; listAgents: () => Promise<string>; listPi?: () => Promise<PiSession[]> }
export type Collector = ReturnType<typeof createCollector>

const isMissing = (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT'
const reason = (error: unknown) => (error instanceof Error ? error.message : String(error))
/** Claude Code names a project's folder after its path. */
const folderName = (path: string) => path.replace(/[^a-zA-Z0-9]/g, '-')

export function createCollector({ config, store, listAgents, listPi = async () => [] }: Deps) {
  const joiner = createJoiner(store)
  const listeners = new Set<(e: TowerEvent) => void>()
  const projectsDir = join(config.claudeDir, 'projects')
  const isOwnFolder = (dir: string) => store.config().repos.some((r) => dir === folderName(r.path))
  /** Worktrees and subfolders start with the repo's name; the session's own folder decides later whose it is. */
  const mayBelong = (dir: string) => store.config().repos.some((r) => dir === folderName(r.path) || dir.startsWith(`${folderName(r.path)}-${r.exact ? '-claude-worktrees-' : ''}`))

  /** What was open at the last look. */
  let open: { agents: AgentSession[]; inPi: PiSession[] } = { agents: [], inPi: [] }
  let states: PersonState[] = []
  let running: RunningAgent[] = []
  /** Transcripts of other projects whose folder name only starts like one of ours. */
  const foreign = new Set<string>()
  const troubles = new Map<string, string>()
  let unreadable = 0
  let lastWarnings: string[] = []
  let timers: NodeJS.Timeout[] = []
  let isStarted = false

  const emit = (e: TowerEvent) => listeners.forEach((fn) => fn(e))
  const warnings = () => [
    ...troubles.values(),
    ...(unreadable ? [`${unreadable} transcript record(s) could not be read. Claude Code may have changed its format, so messages may be missing.`] : []),
  ]
  const emitWarnings = () => {
    const now = warnings()
    if (isDeepStrictEqual(now, lastWarnings)) return
    lastWarnings = now
    emit({ type: 'warnings', warnings: now })
  }
  /** Runs one piece of work; a failure becomes a warning until the same work succeeds. */
  const guarded = (key: string, message: string, work: () => void) => {
    try {
      work()
      troubles.delete(key)
    } catch (error) {
      troubles.set(key, `${message}: ${reason(error)}`)
    }
  }

  const transcripts = (): string[] => readdirSync(projectsDir)
    .filter(mayBelong)
    .flatMap((dir) => readdirSync(join(projectsDir, dir)).filter((f) => f.endsWith('.jsonl')).map((f) => join(projectsDir, dir, f)))

  const readTranscript = (file: string) => {
    if (foreign.has(file)) return
    const from = store.position(file)
    const { size, ino } = statSync(file)
    if (from && from.offset === size && from.inode === ino) return
    const { lines, position } = readNewLines(file, from)
    const parsed = lines.map(parseLine)
    if (!from && !isOwnFolder(basename(dirname(file)))) {
      const cwd = parsed.flatMap((p) => p.events).find((e) => e.type === 'session' && e.cwd !== undefined)
      if (cwd?.type !== 'session') return // Not known yet whose it is: look again next time.
      if (!repoForPath(store.config(), cwd.cwd!)) {
        foreign.add(file)
        return
      }
    }
    let problems = 0
    store.transaction(() => {
      for (const { events, problem } of parsed) {
        events.forEach(joiner.apply)
        if (problem) problems++
      }
      store.setPosition(file, position)
    })
    unreadable += problems
  }

  const readPiFile = (file: string, personId: string) => {
    const sessionId = sessionIdOf(file)
    const from = store.position(file)
    const { size, ino } = statSync(file)
    if (!sessionId || (from && from.offset === size && from.inode === ino)) return
    const { lines, position } = readNewLines(file, from)
    const { events, problems } = parsePiLines(lines, sessionId, personId)
    store.transaction(() => {
      events.forEach(joiner.apply)
      store.setPosition(file, position)
    })
    unreadable += problems
  }

  const readPi = () => {
    const { pi } = store.config()
    for (const { path, person } of pi?.people ?? []) {
      const dir = join(pi!.dir, 'agent/sessions', piFolderName(path))
      // The folder appears with the first session.
      if (!statSync(dir, { throwIfNoEntry: false })) continue
      for (const name of readdirSync(dir).filter((f) => f.endsWith('.jsonl'))) guarded(join(dir, name), `Can't read ${name}`, () => readPiFile(join(dir, name), person))
    }
  }

  /** Sessions are chosen by name, so every open one needs its own. */
  const piConsoles = (sessions: PiSession[], person: Person): Console[] => {
    const paths = store.config().pi?.people.filter((p) => p.person === person.id).map((p) => p.path) ?? []
    const own = sessions.filter((s) => paths.includes(s.cwd)).map((s) => ({ ...s, name: s.name ?? `${person.repo} ${person.role}` }))
    const isRepeated = (name: string) => own.filter((s) => s.name === name).length > 1
    return own.map(({ sessionId, name, busy }) => ({
      name: isRepeated(name) ? `${name} (${sessionId.slice(-4)})` : name, status: busy ? 'working' : 'idle', attachId: null, sessionId,
    }))
  }

  const stateOf = (p: Person): PersonState => {
    const own = p.tool === 'pi' ? piConsoles(open.inPi, p) : open.agents.filter((s) => s.status !== 'offline' && joiner.personForSession(s.sessionId) === p.id)
    const consoles = own.map(({ name, status, attachId, sessionId }) => ({ name, status, attachId, sessionId }))
    const last = own.length === 0 && p.tool !== 'pi' ? joiner.lastSession(p.id) : null
    // Its name in the list is the one it has when it continues.
    const asleep = last && { sessionId: last.sessionId, name: open.agents.find((s) => s.sessionId === last.sessionId)?.name ?? last.name, lastUsed: last.lastUsed }
    return { personId: p.id, status: combineStatus(own.map((s) => s.status)), sessions: own.map((s) => s.name), consoles, ...(asleep && { asleep }) }
  }
  /** Open sessions that belong to nobody. One without a transcript yet may still turn out to be of someone in its project. */
  const findRunning = (): RunningAgent[] => {
    const all = store.config()
    const isOfSomeone = (s: AgentSession) => joiner.personForSession(s.sessionId) !== null || (!joiner.isKnownSession(s.sessionId) && repoForPath(all, s.cwd!) !== null)
    return [
      ...open.agents.filter((s) => s.status !== 'offline' && s.cwd && s.name !== HELPER_NAME && !isOfSomeone(s))
        .map(({ sessionId, name, cwd, status }) => ({ sessionId, name, project: basename(cwd!), path: cwd!, status })),
      ...open.inPi.filter((s) => all.pi && !all.pi.people.some((p) => p.path === s.cwd))
        .map((s): RunningAgent => ({ sessionId: s.sessionId, name: s.name ?? 'pi session', project: basename(s.cwd), path: s.cwd, status: s.busy ? 'working' : 'idle', tool: 'pi' })),
    ]
  }
  const showStates = () => {
    const nextStates = store.config().people.map(stateOf)
    if (!isDeepStrictEqual(nextStates, states)) {
      states = nextStates
      emit({ type: 'states', states })
    }
    const nextRunning = findRunning()
    if (!isDeepStrictEqual(nextRunning, running)) {
      running = nextRunning
      emit({ type: 'running', running })
    }
  }

  const readInbox = (repo: RepoConfig) => {
    const file = join(repo.path, '.claude/liaison/inbox.md')
    let after: string
    let changedAt: string
    try {
      after = readFileSync(file, 'utf8')
      changedAt = statSync(file).mtime.toISOString()
    } catch (error) {
      if (isMissing(error)) return
      throw error
    }
    const before = store.inboxText(repo.name)
    // An empty file is most likely being rewritten at this moment.
    if (after === before || after.trim() === '') return
    store.transaction(() => {
      compareInbox(before, after).forEach((note) => joiner.applyNote(repo.name, note, changedAt, before === null))
      store.setInboxText(repo.name, after)
      joiner.inboxChanged()
    })
  }

  const showChanges = () => guarded('items', "Can't update the messages", () => {
    const { changed, removed } = joiner.flush()
    if (changed.length || removed.length) emit({ type: 'items', items: changed, removed })
  })

  const collector = {
    /** Reads everything that is new in the transcripts and inboxes. */
    tick(): void {
      guarded('projects', `Can't read ${projectsDir}`, () => {
        for (const file of transcripts()) guarded(file, `Can't read ${basename(file)}`, () => readTranscript(file))
      })
      guarded('pi', "Can't read pi's sessions", readPi)
      const { repos, people } = store.config()
      const withLiaison = repos.filter((r) => people.some((p) => p.tool !== 'pi' && p.repo === r.name && p.role === 'liaison'))
      for (const repo of withLiaison) guarded(`inbox ${repo.name}`, `Can't read the ${repo.name} inbox`, () => readInbox(repo))
      showChanges()
      emitWarnings()
    },
    /** Shows a message from the user, its new state, or one that was put aside, without waiting for the next round. */
    outgoingChanged(): void {
      joiner.outgoingChanged()
      showChanges()
    },
    /** Reads the transcripts of someone new, and forgets the messages of someone who was removed, at once. */
    peopleChanged(): void {
      foreign.clear()
      joiner.outgoingChanged()
      collector.tick()
      showStates()
    },
    /** What is needed to add a running agent. Only now its transcript is opened, to see which agent it was started with. */
    findSession(sessionId: string): Found | null {
      const found = running.find((r) => r.sessionId === sessionId)
      if (!found) return null
      if (found.tool === 'pi') return { path: found.path, agent: null, tool: 'pi' }
      const file = join(projectsDir, folderName(found.path), `${sessionId}.jsonl`)
      const lines = statSync(file, { throwIfNoEntry: false }) ? readNewLines(file, null).lines : []
      const agent = lines.filter((l) => l.includes('"agent-setting"')).flatMap((l) => parseLine(l).events).findLast((e) => e.type === 'session' && e.agent !== undefined)
      return { path: found.path, agent: agent?.type === 'session' ? agent.agent! : null, tool: 'claude' }
    },
    async refreshStates(): Promise<void> {
      try {
        const [agents, inPi] = await Promise.all([listAgents(), listPi()])
        open = { agents: parseAgents(agents), inPi }
        troubles.delete('status')
        showStates()
      } catch (error) {
        troubles.set('status', `Can't read the agents' status: ${reason(error)}`)
      }
      emitWarnings()
    },
    start(): void {
      isStarted = true
      const repeat = (index: number, everyMs: number, work: () => void | Promise<void>) => {
        const next = async () => {
          try {
            await work()
          } catch (error) {
            // One failed round must not end the program or stop later rounds.
            console.error(error)
          }
          if (isStarted) timers[index] = setTimeout(next, everyMs)
        }
        void next()
      }
      repeat(0, FILES_EVERY_MS, collector.tick)
      repeat(1, STATUS_EVERY_MS, collector.refreshStates)
    },
    stop(): void {
      isStarted = false
      timers.forEach(clearTimeout)
      timers = []
    },
    items: joiner.items,
    /** Where a closed session has to be continued. */
    folderOf: (sessionId: string): string | null => store.config().people.map((p) => joiner.lastSession(p.id)).find((s) => s?.sessionId === sessionId)?.cwd ?? null,
    /** Nobody is running before the first look. */
    states: () => (states.length > 0 ? states : store.config().people.map((p): PersonState => ({ personId: p.id, status: 'offline', sessions: [] }))),
    running: () => running,
    warnings,
    subscribe(fn: (e: TowerEvent) => void): () => void {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
  }
  return collector
}
