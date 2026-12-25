import { readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import type { Console, Person, PersonState, TowerEvent } from '../shared/types.ts'
import { repoForPath } from './config.ts'
import type { Config, RepoConfig } from './config.ts'
import { compareInbox } from './inbox.ts'
import { createJoiner } from './join.ts'
import { parsePiLines, piFolderName, sessionIdOf } from './pi.ts'
import type { PiSession } from './piLink.ts'
import { combineStatus, parseAgents } from './status.ts'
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
  const joiner = createJoiner(store, config)
  const listeners = new Set<(e: TowerEvent) => void>()
  const projectsDir = join(config.claudeDir, 'projects')
  const folders = config.repos.map((r) => folderName(r.path))

  let states: PersonState[] = config.people.map((p) => ({ personId: p.id, status: 'offline', sessions: [] }))
  /** Transcripts of other projects whose folder name only starts like one of ours. */
  const foreign = new Set<string>()
  const troubles = new Map<string, string>()
  let unreadable = 0
  let lastWarnings: string[] = []
  let timers: NodeJS.Timeout[] = []
  let running = false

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
    // Worktrees and subfolders start with the repo's name; the session's own folder decides later whose it is.
    .filter((dir) => folders.some((f) => dir === f || dir.startsWith(`${f}-`)))
    .flatMap((dir) => readdirSync(join(projectsDir, dir)).filter((f) => f.endsWith('.jsonl')).map((f) => join(projectsDir, dir, f)))

  const readTranscript = (file: string) => {
    if (foreign.has(file)) return
    const from = store.position(file)
    const { size, ino } = statSync(file)
    if (from && from.offset === size && from.inode === ino) return
    const { lines, position } = readNewLines(file, from)
    const parsed = lines.map(parseLine)
    if (!from && !folders.includes(basename(dirname(file)))) {
      const cwd = parsed.flatMap((p) => p.events).find((e) => e.type === 'session' && e.cwd !== undefined)
      if (cwd?.type !== 'session') return // Not known yet whose it is: look again next time.
      if (!repoForPath(config, cwd.cwd!)) {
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
    for (const { path, person } of config.pi?.people ?? []) {
      const dir = join(config.pi!.dir, 'agent/sessions', piFolderName(path))
      // The folder appears with the first session.
      if (!statSync(dir, { throwIfNoEntry: false })) continue
      for (const name of readdirSync(dir).filter((f) => f.endsWith('.jsonl'))) guarded(join(dir, name), `Can't read ${name}`, () => readPiFile(join(dir, name), person))
    }
  }

  /** Sessions are chosen by name, so every open one needs its own. */
  const piConsoles = (sessions: PiSession[], person: Person): Console[] => {
    const paths = config.pi?.people.filter((p) => p.person === person.id).map((p) => p.path) ?? []
    const own = sessions.filter((s) => paths.includes(s.cwd)).map((s) => ({ ...s, name: s.name ?? `${person.repo} ${person.role}` }))
    const isRepeated = (name: string) => own.filter((s) => s.name === name).length > 1
    return own.map(({ sessionId, name, busy }) => ({
      name: isRepeated(name) ? `${name} (${sessionId.slice(-4)})` : name, status: busy ? 'working' : 'idle', attachId: null, sessionId,
    }))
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
      for (const repo of config.repos) guarded(`inbox ${repo.name}`, `Can't read the ${repo.name} inbox`, () => readInbox(repo))
      showChanges()
      emitWarnings()
    },
    /** Shows a message from the user, its new state, or one that was put aside, without waiting for the next round. */
    outgoingChanged(): void {
      joiner.outgoingChanged()
      showChanges()
    },
    async refreshStates(): Promise<void> {
      try {
        const [agents, inPi] = await Promise.all([listAgents(), listPi()])
        const sessions = parseAgents(agents).map((s) => ({ ...s, personId: joiner.personForSession(s.sessionId) }))
        const next = config.people.map((p): PersonState => {
          const own = p.tool === 'pi' ? piConsoles(inPi, p) : sessions.filter((s) => s.personId === p.id && s.status !== 'offline')
          return { personId: p.id, status: combineStatus(own.map((s) => s.status)), sessions: own.map((s) => s.name), consoles: own.map(({ name, status, attachId, sessionId }) => ({ name, status, attachId, sessionId })) }
        })
        troubles.delete('status')
        if (!isDeepStrictEqual(next, states)) {
          states = next
          emit({ type: 'states', states })
        }
      } catch (error) {
        troubles.set('status', `Can't read the agents' status: ${reason(error)}`)
      }
      emitWarnings()
    },
    start(): void {
      running = true
      const repeat = (index: number, everyMs: number, work: () => void | Promise<void>) => {
        const next = async () => {
          try {
            await work()
          } catch (error) {
            // One failed round must not end the program or stop later rounds.
            console.error(error)
          }
          if (running) timers[index] = setTimeout(next, everyMs)
        }
        void next()
      }
      repeat(0, FILES_EVERY_MS, collector.tick)
      repeat(1, STATUS_EVERY_MS, collector.refreshStates)
    },
    stop(): void {
      running = false
      timers.forEach(clearTimeout)
      timers = []
    },
    items: joiner.items,
    states: () => states,
    warnings,
    subscribe(fn: (e: TowerEvent) => void): () => void {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
  }
  return collector
}
