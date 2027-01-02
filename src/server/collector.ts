import { homedir } from 'node:os'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import type { Console, Elsewhere, Obstacle, Person, PersonState, RunningAgent, SessionChoices, Status, TowerEvent, NewRole } from '../shared/types.ts'
import { isCurrent, isInProject, piPersonFor, repoForPath } from './config.ts'
import type { Config, Member, RepoConfig } from './config.ts'
import { compareInbox } from './inbox.ts'
import { TOOL_NAMES, TOOLS } from '../shared/tools.ts'
import type { OtherTool, Tool } from '../shared/tools.ts'
import { copilotFile, isSessionId, parseCopilotLines } from './copilot.ts'
import { HELPER_NAME } from './courier.ts'
import { inOrder } from './inOrder.ts'
import { createJoiner } from './join.ts'
import { parsePiLines, piFolderName, piSessionsDir, sessionIdOf } from './pi.ts'
import type { AddOnSession, PiRole, PiSession, GuardRules } from './piLink.ts'
import { roleFolders } from './roleFolders.ts'
import type { HelperFor } from './workflows.ts'
import { leads, leaderRole } from '../shared/workflows.ts'
import { cantBeStarted, canOnlyRead } from '../shared/lead.ts'
import { isSameRole } from '../shared/roles.ts'
import { onlyReads } from './roleCheck.ts'
import { createRolesInUse } from './rolesInUse.ts'
import type { LastPlace, NewStart, OpenSession } from './rolesInUse.ts'
import { memberFor, removedBefore } from './roster.ts'
import { claudeFolderName as folderName, createHistory } from './history.ts'
import type { Found, OwnedSession } from './roster.ts'
import { combineStatus, parseAgents } from './status.ts'
import type { AgentSession } from './status.ts'
import type { Store } from './store.ts'
import { readNewLines } from './tail.ts'
import { parseLine } from './transcript.ts'
import { folderOfProject } from './projectFolders.ts'

const FILES_EVERY_MS = 1000
const STATUS_EVERY_MS = 2000
/** Claude Code deletes transcripts this long after their last use, unless the user has set another time. */
const CLEANUP_AFTER_MS = 30 * 24 * 60 * 60 * 1000

const LOST_UNKNOWN = 'Can’t check who can be continued'

interface Deps { config: Config; store: Store; /** EverTower's own folder. */ towerDir?: string; listAgents: () => Promise<string>; listPi?: () => Promise<PiSession[]>; listCopilot?: () => Promise<AddOnSession[]>; setPiRole?: (sessionId: string, role: PiRole | null) => Promise<boolean>; setPiHelpers?: (sessionId: string, helpers: PiRole[]) => Promise<boolean>; setPiGuard?: (sessionId: string, rules: GuardRules) => Promise<boolean>; }
export type Collector = ReturnType<typeof createCollector>

const isMissing = (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT'
const reason = (error: unknown) => (error instanceof Error ? error.message : String(error))

export function createCollector({ config, store, towerDir, listAgents, listPi = async () => [], listCopilot = async () => [], setPiRole = async () => false, setPiHelpers = async () => false, setPiGuard = async () => false }: Deps) {
  const joiner = createJoiner(store)
  const roles = createRolesInUse({ store, claudeDir: config.claudeDir, ...(config.rolesDir && { folders: roleFolders(config.claudeDir, config.rolesDir) }), ...(config.copilot && { copilot: { dir: config.copilot.dir, ...(config.rolesDir && { folders: roleFolders(config.copilot.dir, config.rolesDir) }) } }), ...(towerDir && { towerDir }) })
  const hasHistory = createHistory(config)
  const listeners = new Set<(e: TowerEvent) => void>()
  const stepListeners = new Set<() => void>()
  const projectsDir = join(config.claudeDir, 'projects')
  const isOwnFolder = (dir: string) => store.config().repos.some((r) => dir === folderName(r.path))
  /** Worktrees and subfolders start with the repo's name; the session's own folder decides later whose it is. */
  const mayBelong = (dir: string) => store.config().repos.some((r) => dir === folderName(r.path) || dir.startsWith(`${folderName(r.path)}-${r.exact ? '-claude-worktrees-' : ''}`))

  /** What was open at the last look. */
  let open: { agents: AgentSession[]; inPi: PiSession[]; inCopilot: AddOnSession[] } = { agents: [], inPi: [], inCopilot: [] }
  /** The tools that didn't answer at the last look, and why. */
  let silent: ReadonlyMap<Tool, unknown> = new Map()
  /** Every tool on its own, so that one that is missing doesn't hide the others. What was known of it stays. */
  const look = async () => {
    const failed = new Map<Tool, unknown>()
    const ask = async <T>(tool: Tool, work: () => Promise<T>, before: T): Promise<T> => {
      try {
        return await work()
      } catch (error) {
        failed.set(tool, error)
        return before
      }
    }
    const [agents, inPi, inCopilot] = await Promise.all([
      ask('claude', async () => parseAgents(await listAgents()), open.agents), ask('pi', listPi, open.inPi), ask('copilot', listCopilot, open.inCopilot),
    ])
    silent = failed
    return { agents, inPi, inCopilot }
  }
  /** Without Claude Code there is nothing to warn about, unless someone works in it. */
  const noteSilent = () => {
    for (const tool of TOOLS) {
      const key = `status ${tool}`
      const error = silent.get(tool)
      if (error === undefined || (tool === 'claude' && isMissing(error) && !currentPeople().some((p) => homeOf(p) === 'claude'))) troubles.delete(key)
      else troubles.set(key, `Can't read the agents' status${tool === 'claude' ? '' : ` in ${TOOL_NAMES[tool]}`}: ${reason(error)}`)
    }
  }
  let states: PersonState[] = []
  let running: RunningAgent[] = []
  /** Transcripts of other projects whose folder name only starts like one of ours. */
  const foreign = new Set<string>()
  const troubles = new Map<string, string>()
  let unreadable = 0
  let lastWarnings: string[] = []
  let timers: NodeJS.Timeout[] = []
  let isStarted = false

  const emit = inOrder((e: TowerEvent) => listeners.forEach((fn) => fn(e)))
  const warnings = () => [
    ...troubles.values(),
    ...roles.warnings(),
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

  /** Without a project, none could belong to anybody, and the folder may not exist yet. */
  const transcripts = (): string[] => (store.config().repos.length === 0 ? [] : readdirSync(projectsDir))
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

  /** pi and Copilot each keep a session in one file. */
  const readSessionFile = (file: string, sessionId: string, personId: string, parse: typeof parsePiLines) => {
    const from = store.position(file)
    const { size, ino } = statSync(file)
    if (from && from.offset === size && from.inode === ino) return
    const { lines, position } = readNewLines(file, from)
    const { events, problems } = parse(lines, sessionId, personId)
    store.transaction(() => {
      events.forEach(joiner.apply)
      store.setPosition(file, position)
    })
    unreadable += problems
  }

  const readPi = () => {
    const { pi } = store.config()
    for (const path of new Set(pi?.people.map((p) => p.path))) {
      const dir = join(piSessionsDir(pi!.dir), piFolderName(path))
      // The folder appears with the first session.
      if (!statSync(dir, { throwIfNoEntry: false })) continue
      for (const name of readdirSync(dir).filter((f) => f.endsWith('.jsonl'))) {
        const sessionId = sessionIdOf(name)
        const person = sessionId && piPersonFor(store.config(), sessionId, path)
        if (person) guarded(join(dir, name), `Can't read ${name}`, () => readSessionFile(join(dir, name), sessionId, person, parsePiLines))
      }
    }
  }

  /** Only sessions the user has given to someone. VS Code keeps its own ones there too. */
  const readCopilot = () => {
    const { copilot } = config
    if (!copilot) return
    for (const { session, person } of store.sessionsIn('copilot').filter((s) => isSessionId(s.session))) {
      const file = copilotFile(copilot.dir, session)
      // It appears with the first message.
      if (statSync(file, { throwIfNoEntry: false })) guarded(file, `Can't read the Copilot session ${session}`, () => readSessionFile(file, session, person, parseCopilotLines))
    }
  }

  const addOnStatus = ({ busy, waiting }: Pick<AddOnSession, 'busy' | 'waiting'>): Status => (waiting ? 'waiting' : busy ? 'working' : 'idle')
  const isOpenIn = (tool: OtherTool, sessionId: string) => (tool === 'pi' ? open.inPi : open.inCopilot).some((s) => s.sessionId === sessionId)
  /** A session of Copilot is only ever someone's because the user said so. */
  const addOnPersonFor = (tool: OtherTool, { sessionId, cwd }: AddOnSession): string | null =>
    (tool === 'pi' ? piPersonFor(store.config(), sessionId, cwd) : store.config().owners?.[sessionId] ?? null)
  const addOnSessionsOf = (person: Person): (AddOnSession & { tool: OtherTool })[] => [...open.inPi.map((s) => ({ ...s, tool: 'pi' as const })), ...open.inCopilot.map((s) => ({ ...s, tool: 'copilot' as const }))]
    .filter((s) => addOnPersonFor(s.tool, s) === person.id)
  /** Sessions are chosen by name, so every open one needs its own. */
  const addOnConsoles = (person: Person): Console[] => {
    const own = addOnSessionsOf(person).map((s) => ({ ...s, name: s.name ?? `${person.repo} ${person.role}` }))
    const isRepeated = (name: string) => own.filter((s) => s.name === name).length > 1
    return own.map(({ sessionId, name, tool, ...s }) => ({
      name: isRepeated(name) ? `${name} (${sessionId.slice(-4)})` : name, status: addOnStatus(s), attachId: null, sessionId, tool,
    }))
  }

  const inClaude = ({ sessionId, name, cwd, status }: AgentSession): RunningAgent => ({ sessionId, name, project: basename(cwd!), path: cwd!, status })
  const inAddOn = (tool: OtherTool) => (s: AddOnSession): RunningAgent =>
    ({ sessionId: s.sessionId, name: s.name ?? `${TOOL_NAMES[tool]} session`, project: basename(s.cwd), path: s.cwd, status: addOnStatus(s), tool })
  /** The agent a session was started with. Undefined until its transcript shows that it has begun. */
  const startedWith = ({ sessionId, path }: RunningAgent): string | null | undefined => {
    if (joiner.isKnownSession(sessionId)) return joiner.agentOf(sessionId)
    const ours = store.startedWith(sessionId)
    if (ours !== undefined) return ours
    const file = join(projectsDir, folderName(path), `${sessionId}.jsonl`)
    const lines = statSync(file, { throwIfNoEntry: false }) ? readNewLines(file, null).lines : []
    const agent = lines.filter((l) => l.includes('"agent-setting"')).flatMap((l) => parseLine(l).events).findLast((e) => e.type === 'session' && e.agent !== undefined)
    if (agent?.type === 'session') return agent.agent!
    return lines.some((l) => /"type":\s*"(?:user|assistant)"/.test(l)) ? null : undefined
  }
  const openPi = (s: PiSession): OpenSession => ({ agent: inAddOn('pi')(s), startedWith: null, pi: s })
  /** Its name can be the user's first message. Until they say whose session it is, nothing of it is shown. */
  const inCopilot = (s: AddOnSession): RunningAgent => ({ ...inAddOn('copilot')(addOnPersonFor('copilot', s) === null ? { ...s, name: null } : s), ...(onlyReads(s.available) && { onlyReads: true as const }) })
  const openCopilot = (s: AddOnSession): OpenSession => ({ agent: inCopilot(s), startedWith: s.active?.name ?? null, copilot: { active: s.active, available: s.available } })
  const openClaude = (s: AgentSession): OpenSession => ({ agent: inClaude(s), startedWith: startedWith(inClaude(s)) })
  const openSession = (sessionId: string): OpenSession | null => {
    const pi = open.inPi.find((s) => s.sessionId === sessionId)
    if (pi) return openPi(pi)
    const copilot = open.inCopilot.find((s) => s.sessionId === sessionId)
    if (copilot) return openCopilot(copilot)
    const claude = open.agents.find((s) => s.sessionId === sessionId && s.status !== 'offline' && s.cwd && s.name !== HELPER_NAME)
    return claude ? openClaude(claude) : null
  }
  /** Set only for sessions that can't be given to someone else. A folder in the settings file doesn't bind its sessions. */
  const ownerOf = (sessionId: string): Person | null => {
    const { pi } = store.config()
    const id = isOpenIn('pi', sessionId) ? pi?.people.find((p) => p.sessions?.includes(sessionId))?.person : joiner.personForSession(sessionId)
    return store.people().find((p) => p.id === id) ?? null
  }
  /** Counted as someone's only because of its agent, while they can go on in another one: the user may say that it is someone new. Not once the user has written to them there, which would part questions from answers. */
  const isFree = (sessionId: string): boolean => {
    const owner = ownerOf(sessionId)
    if (!owner) return true
    if (isOpenIn('pi', sessionId) || isOpenIn('copilot', sessionId) || store.config().owners?.[sessionId] !== undefined) return false
    const names = open.agents.filter((s) => s.sessionId === sessionId).map((s) => s.name)
    return !store.hasMessage(sessionId, owner.id, names) && joiner.sessionsOf(owner.id).some((s) => s.session !== sessionId && s.tool === homeOf(owner) && hasHistory(s.tool, s.session, s.path))
  }
  const homeOf = (p: Person): Tool => p.tool ?? 'claude'
  const claudeSessionsOf = (p: Person) => open.agents.filter((s) => s.status !== 'offline' && !store.retired().has(s.sessionId) && joiner.personForSession(s.sessionId) === p.id)
  /** In every tool: an older session may still be open, or open again. */
  const openSessionsOf = (p: Person): OpenSession[] => [
    ...open.inPi.filter((s) => piPersonFor(store.config(), s.sessionId, s.cwd) === p.id).map(openPi),
    ...open.inCopilot.filter((s) => addOnPersonFor('copilot', s) === p.id).map(openCopilot),
    ...claudeSessionsOf(p).filter((s) => s.cwd).map(openClaude),
  ]
  const lastPlaceOf = (p: Person, tool: Tool): LastPlace | null => {
    const last = joiner.lastSession(p.id, tool)
    return last ? { sessionId: last.sessionId, path: last.cwd }
      : openSessionsOf(p).filter((s) => (s.agent.tool ?? 'claude') === tool).map((s) => ({ sessionId: s.agent.sessionId, path: s.agent.path }))[0] ?? null
  }
  /** The projects a coordinator reads. */
  const foldersFor = (personId: string): string[] => store.covers(personId).flatMap((name) => folderOfProject(store, name) ?? [])
  const restartOf = (p: Person, tool: Tool): string | undefined => {
    const last = lastPlaceOf(p, tool)
    if (last && p.candidate && tool === 'copilot') return roles.restartCandidate(p, last) ?? undefined
    return (last && roles.restart(tool, last.sessionId, last.path, foldersFor(p.id))) ?? undefined
  }
  /** The command for a tool someone doesn't work in now. Their role may have changed since, or its file may be gone. */
  const elsewhereIn = (p: Member, tool: Tool): Elsewhere[] => {
    const last = lastPlaceOf(p, tool)
    const plain = restartOf(p, tool)
    if (!last || !plain || !hasHistory(tool, last.sessionId, last.path)) return []
    // In pi, EverTower gives the role again when the session opens.
    if (tool === 'pi') return [{ tool, restart: plain }]
    const agent: RunningAgent = { sessionId: last.sessionId, name: p.name, project: basename(last.path), path: last.path, status: 'offline', ...(tool !== 'claude' && { tool }) }
    const problem = tool === 'copilot' ? roles.check(p.role, { agent, startedWith: null }) : roles.problemOf(p, { agent, startedWith: startedWith(agent) }, last)
    if (!problem) return [{ tool, restart: plain }]
    const withRole = problem.ways.flatMap((w) => w.steps).find((s) => s.command?.includes(` --resume ${last.sessionId} `))?.command
    return [withRole ? { tool, restart: withRole } : { tool, problem: problem.reason }]
  }
  const elsewhereOf = (p: Member): Pick<PersonState, 'elsewhere'> => {
    const elsewhere = TOOLS.filter((t) => t !== homeOf(p)).flatMap((t) => elsewhereIn(p, t))
    return elsewhere.length > 0 ? { elsewhere } : {}
  }
  /** Gives every open pi session the role of its person, and takes it from sessions of nobody. True when something changed. */
  const applyRoles = async (): Promise<boolean> => {
    const { people } = store.config()
    const changes = open.inPi.filter((s) => s.takesRoles).flatMap((s) => {
      const role = roles.wanted(people.find((p) => p.id === piPersonFor(store.config(), s.sessionId, s.cwd)), openPi(s))
      return role === undefined || (role?.print ?? null) === (s.role?.print ?? null) ? [] : [{ sessionId: s.sessionId, role }]
    })
    return (await Promise.all(changes.map((c) => setPiRole(c.sessionId, c.role)))).includes(true)
  }

  const currentPeople = () => store.config().people.filter(isCurrent)
  const leaderOf = (repo: string, lead = false) => currentPeople().find((p) => p.repo === repo && isSameRole(p.role, leaderRole(lead)) && !p.candidate)
  /** Whether the worker of a project, or its research lead, could start a helper with this role. Before there is one, as in Claude Code. */
  const helperFor: HelperFor = (repo, role, print, lead = false) => {
    const worker = leaderOf(repo, lead)
    const session = worker && openSessionsOf(worker)[0]
    const path = session?.agent.path ?? store.config().repos.find((r) => r.name === repo)?.path ?? (worker && lastPlaceOf(worker, homeOf(worker))?.path) ?? homedir()
    const helper = roles.helperFor(role, session ? session.agent.tool ?? 'claude' : worker ? homeOf(worker) : 'claude', path, session?.pi, print)
    if (!lead || helper.obstacle || canOnlyRead(helper.tools)) return helper
    return { ...helper, obstacle: { reason: cantBeStarted(role), ways: [{ title: 'Choose another role', steps: [{ text: 'For checking claims, take the fact checker. An own role only needs “Read files and search the web” in Roles.' }] }] } }
  }
  /** Tells every open pi session which helpers its worker can start, and takes them from everyone else. True when something changed. */
  const applyHelpers = async (): Promise<boolean> => {
    const changes = open.inPi.flatMap((s) => {
      if (!s.helpers) return []
      const worker = currentPeople().find((p) => p.id === piPersonFor(store.config(), s.sessionId, s.cwd) && leaderOf(p.repo)?.id === p.id)
      const steps = worker ? store.workflows().filter((w) => w.repo === worker.repo && !w.lead).flatMap((w) => w.steps).filter((x) => !leads(x.role)) : []
      const found = steps.flatMap((x) => roles.helperFor(x.role, 'pi', s.cwd, s, x.print ?? '').inPi ?? [])
      const helpers = found.filter((h, i) => found.findIndex((x) => x.name === h.name) === i)
      return isDeepStrictEqual(helpers.map((h) => h.print), s.helpers) ? [] : [setPiHelpers(s.sessionId, helpers)]
    })
    return (await Promise.all(changes)).includes(true)
  }
  /** Tells every open pi session which projects there are, so that it asks before changing another one. True when something changed. */
  const applyGuards = async (): Promise<boolean> => {
    const { people, repos } = store.config()
    const changes = open.inPi.flatMap((s) => {
      if (!s.guard) return []
      const person = people.find((p) => p.id === piPersonFor(store.config(), s.sessionId, s.cwd))
      const rules = { projects: repos.map((r) => r.path), own: repos.filter((r) => r.name === person?.repo).map((r) => r.path) }
      return isDeepStrictEqual(rules, s.guard.rules) ? [] : [setPiGuard(s.sessionId, rules)]
    })
    return (await Promise.all(changes)).includes(true)
  }
  /** Uses the names and photos the user has given. */
  const asShown = (people: Member[]): Member[] => {
    const shown = new Map(store.people().map((p) => [p.id, p]))
    return people.map((p) => ({ ...p, name: shown.get(p.id)?.name ?? p.name, photo: shown.get(p.id)?.photo ?? p.photo }))
  }
  const isHistoryGone = (p: Member): boolean => {
    const last = joiner.lastSession(p.id, homeOf(p))
    return last !== null && !hasHistory(homeOf(p), last.sessionId, last.cwd)
  }
  /** Looks who can't be continued any more. From then on new sessions aren't theirs, but everything until now stays theirs. */
  const findLost = (goneOn: ReadonlySet<string> = new Set()) => {
    const changed = currentPeople().filter((p) => !p.candidate).filter((p) => {
      const isLost = openSessionsOf(p).length === 0 && !goneOn.has(p.id) && isHistoryGone(p)
      return isLost !== (p.lost === true)
    })
    if (changed.length === 0) return
    // Whoever came instead has the same agent, which no longer tells them apart once the old one is back.
    const back = new Set(changed.filter((p) => p.lost).map((p) => p.repo))
    const affected = [...changed, ...currentPeople().filter((p) => back.has(p.repo) && !changed.includes(p))]
    const sessions = affected.flatMap((p) => joiner.sessionsOf(p.id))
    store.transaction(() => {
      sessions.forEach(store.giveSession)
      changed.forEach((p) => store.setLost(p.id, !p.lost))
    })
    joiner.outgoingChanged()
    showChanges()
  }

  /** Who went on in a session that isn't read yet, and that began when the last one most likely still existed. */
  const findGoneOn = (): Set<string> => new Set((currentPeople().some(isHistoryGone) ? transcripts() : []).filter((f) => !store.position(f)).flatMap((f) => {
    const events = readNewLines(f, null).lines.flatMap((l) => parseLine(l).events)
    const cwd = events.find((e) => e.type === 'session' && e.cwd !== undefined)
    const agent = events.findLast((e) => e.type === 'session' && e.agent !== undefined)
    const repo = cwd?.type === 'session' ? repoForPath(store.config(), cwd.cwd!) : null
    const person = repo && memberFor(store.config(), repo, agent?.type === 'session' ? agent.agent! : null)
    const last = person && joiner.lastSession(person.id, 'claude')
    const began = events.flatMap((e) => ('at' in e && e.at ? [Date.parse(e.at)] : [])).toSorted((a, b) => a - b)[0]
    return person && last && began !== undefined && began < Date.parse(last.lastUsed) + CLEANUP_AFTER_MS ? [person.id] : []
  }))

  const stateOf = (p: Member): PersonState => {
    const gone = p.lost ? lastPlaceOf(p, homeOf(p)) : null
    if (gone) return { personId: p.id, status: 'offline', sessions: [], lost: roles.lostOf(asShown([p])[0]!, gone), ...(roles.canMeetSuccessor(p) && { canMeetSuccessor: true as const }), ...elsewhereOf(p) }
    const own: Console[] = [...addOnConsoles(p), ...claudeSessionsOf(p)]
    const consoles = own.map(({ name, status, attachId, sessionId, tool }) => ({ name, status, attachId, sessionId, ...(tool && { tool }) }))
    const home = homeOf(p)
    const last = own.length === 0 && home === 'claude' ? joiner.lastSession(p.id, home) : null
    // Its name in the list is the one it has when it continues.
    const asleep = last && { sessionId: last.sessionId, name: open.agents.find((s) => s.sessionId === last.sessionId)?.name ?? last.name, lastUsed: last.lastUsed }
    const openNow = openSessionsOf(p)
    const roleProblem = (openNow.length > 0 ? openNow : [null]).map((s) => roles.problemOf(p, s, lastPlaceOf(p, home))).find((x) => x !== null)
    const roleUpdate = openNow.map((s) => roles.updateOf(p, s)).find((x) => x !== null)
    // Until their history has been read, only the session itself is known.
    const theirs = store.sessionsIn('copilot').find((s) => s.person === p.id)
    const toEmploy = p.candidate && home === 'copilot' ? roles.problemOfEmploying(p, openNow[0] ?? null, lastPlaceOf(p, home) ?? (theirs ? { sessionId: theirs.session, path: theirs.path } : null)) : null
    // It would bring back an agent without the role; the problem says what to do instead.
    const restart = home === 'claude' && roleProblem ? undefined : restartOf(p, home)
    const folder = openNow[0]?.agent.path ?? lastPlaceOf(p, home)?.path ?? store.config().repos.find((r) => r.name === p.repo)?.path
    const guards = openNow.flatMap((s) => (s.pi?.guard?.rules ? [s.pi.guard] : []))
    const mail = folder ? roles.mailOf(p, folder) : null
    return { personId: p.id, status: combineStatus(own.map((s) => s.status)), sessions: own.map((s) => s.name), consoles, ...(mail && { mail }), ...(asleep && { asleep }), ...(roleProblem && { roleProblem }), ...(!roleProblem && guards.length > 0 && { guarded: { safeGuard: guards.every((g) => g.safeGuard) } }), ...(roleUpdate && { roleUpdate }), ...(toEmploy && { toEmploy }), ...(restart && { restart }), ...elsewhereOf(p) }
  }
  /** Open sessions that belong to nobody. One without a transcript yet may still turn out to be of someone in its project. */
  const findRunning = (): RunningAgent[] => {
    const all = store.config()
    const isOfSomeone = (s: AgentSession) => joiner.personForSession(s.sessionId) !== null || (!joiner.isKnownSession(s.sessionId) && repoForPath(all, s.cwd!) !== null)
    return [
      ...open.agents.filter((s) => s.status !== 'offline' && s.cwd && s.name !== HELPER_NAME && !isOfSomeone(s))
        .map(inClaude),
      ...open.inPi.filter((s) => all.pi && !piPersonFor(all, s.sessionId, s.cwd)).map(inAddOn('pi')),
      ...open.inCopilot.filter((s) => addOnPersonFor('copilot', s) === null).map(inCopilot),
    ]
  }
  const showStates = () => {
    roles.forget()
    const nextStates = currentPeople().map(stateOf)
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
    if (joiner.takeSteps()) stepListeners.forEach((fn) => fn())
  })

  const collector = {
    /** Reads everything that is new in the transcripts and inboxes. */
    tick(): void {
      guarded('projects', `Can't read ${projectsDir}`, () => {
        for (const file of transcripts()) guarded(file, `Can't read ${basename(file)}`, () => readTranscript(file))
      })
      guarded('pi', "Can't read pi's sessions", readPi)
      guarded('copilot', "Can't read Copilot's sessions", readCopilot)
      const { repos, people } = store.config()
      const withLiaison = repos.filter((r) => people.some((p) => isInProject(p) && p.repo === r.name && p.role === 'liaison'))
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
    /** What is needed to add a running agent, unless it is someone's for good. */
    findSession(sessionId: string): Found | null {
      const found = openSession(sessionId)
      return found && isFree(sessionId) ? { sessionId, path: found.agent.path, agent: found.startedWith ?? null, tool: found.agent.tool ?? 'claude' } : null
    },
    /** Who an open session could be. Only now its transcript is opened, to see which agent it was started with. */
    choicesFor(sessionId: string): SessionChoices | null {
      const found = openSession(sessionId)
      if (!found) return null
      roles.forget()
      const { pi } = store.config()
      const people = asShown(currentPeople().filter((p) => !p.candidate))
      const project = repoForPath(store.config(), found.agent.path)?.name
      const worksThere = (p: Member) => p.repo === project || (p.worksFrom !== undefined && p.worksFrom === project) || pi?.people.some((x) => x.person === p.id && x.path === found.agent.path)
      const possible = ownerOf(sessionId) ? [] : people.filter(worksThere)
      const returning = possible.filter((p) => !p.lost).map((p) => ({ person: p, open: openSessionsOf(p)[0] ?? null }))
      const choices = roles.choicesFor(found, ownerOf(sessionId), returning, possible.filter((p) => p.lost), isFree(sessionId))
      const free = collector.findSession(sessionId)
      const before = free && removedBefore(store, free)
      return { ...choices, ...(before && { before: { name: before.name, photo: before.photo, isTheirs: store.config().owners?.[sessionId] !== undefined, assignment: store.assignmentOf(before.id) } }) }
    },
    /** Everything someone has worked in so far. */
    sessionsOf: (personId: string): OwnedSession[] => joiner.sessionsOf(personId),
    /** The new session may have worked before the user said who it is, but never while the old one still did. */
    takeOverTime(oldId: string, sessionId: string): string {
      const last = TOOLS.flatMap((tool) => joiner.lastSession(oldId, tool)?.lastUsed ?? [])
      const began = store.startOf(sessionId) ?? new Date().toISOString()
      return new Date(Math.max(...[began, ...last].map((at) => Date.parse(at)))).toISOString()
    },
    /** The sessions of whoever has the agent of this one now. They stay theirs when someone else gets the same agent. */
    sessionsWithAgent: ({ sessionId, tool, path, agent }: Found): OwnedSession[] => {
      const repo = tool === 'claude' ? repoForPath(store.config(), path) : null
      const holder = repo && memberFor(store.config(), repo, agent)
      return holder ? joiner.sessionsOf(holder.id).filter((s) => s.session !== sessionId) : []
    },
    /** Why someone can't get this role now. */
    problemOfChange(personId: string, role: string): Obstacle | null {
      const person = store.config().people.find((p) => p.id === personId)
      roles.forget()
      const gone = person?.lost ? lastPlaceOf(person, homeOf(person)) : null
      if (person && gone) return roles.lostOf(asShown([person])[0]!, gone)
      return person ? roles.problemOfChange(person, role, openSessionsOf(person), lastPlaceOf(person, homeOf(person)), restartOf(person, homeOf(person))) : null
    },
    /** Uses the version of their role that the user has seen. Returns why not. */
    approveRole(personId: string, print: string): Obstacle | null {
      roles.forget()
      const person = store.config().people.find((p) => p.id === personId)
      const session = person && openSessionsOf(person).find((s) => roles.updateOf(person, s)?.print === print)
      if (!person || !session) return { reason: 'The file has changed again, or the session is closed. Look at the profile once more.', ways: [] }
      const obstacle = roles.updateOf(person, session)!.obstacle
      if (!obstacle) roles.approve(person, session, print)
      return obstacle
    },
    helperFor,
    /** Every role, and whether someone new could get it in this folder. */
    rolesForNew: (path: string, folder?: string): NewStart[] => {
      roles.forget()
      return roles.forNew(path, folder)
    },
    /** The same for a pi session. Null when it isn't open. Without one, only the roles themselves are checked. */
    rolesForPi(path: string, sessionId: string | null): NewRole[] | null {
      const session = sessionId === null ? undefined : openSession(sessionId)
      if (session === null || (session && !session.pi)) return null
      roles.forget()
      return roles.forPi(path, session)
    },
    /** Null when the session is closed. */
    rolesForCopilot(path: string, sessionId: string | null, dirs: string[]): NewRole[] | null {
      const session = sessionId === null ? undefined : openSession(sessionId)
      if (session === null || (session && !session.copilot)) return null
      roles.forget()
      return roles.forCopilot(path, dirs, session)
    },
    rolesWithFiles: () => {
      roles.forget()
      roles.adopt()
      return roles.withFiles(store.roles())
    },
    async refreshStates(): Promise<void> {
      try {
        open = await look()
        roles.forget()
        // Only what the sessions themselves report afterwards counts.
        if ([await applyGuards(), await applyRoles(), await applyHelpers()].includes(true)) open = { ...open, inPi: await listPi() }
        troubles.delete('status')
        noteSilent()
        // Someone may still be open in a tool that doesn't answer.
        if (silent.size === 0) guarded('lost', LOST_UNKNOWN, () => findLost())
        showStates()
      } catch (error) {
        troubles.set('status', `Can't read the agents' status: ${reason(error)}`)
      }
      emitWarnings()
    },
    /** Ends when everything new has been read once. */
    async start(): Promise<void> {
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
      // Whoever was lost in the meantime has to be known before new sessions are read, or they would count as theirs.
      showChanges()
      // Of a tool that doesn't answer, only the files count.
      open = await look()
      guarded('lost', LOST_UNKNOWN, () => findLost(findGoneOn()))
      if (!isStarted) return
      repeat(0, FILES_EVERY_MS, collector.tick)
      repeat(1, STATUS_EVERY_MS, collector.refreshStates)
    },
    stop(): void {
      isStarted = false
      timers.forEach(clearTimeout)
      timers = []
    },
    items: joiner.items,
    personForSession: joiner.personForSession,
    /** Tells when an agent has written down the steps of its task. */
    onSteps(fn: () => void): void { stepListeners.add(fn) },
    /** Whether Claude Code answers. */
    claude: (): 'ready' | 'noProgram' | 'noAnswer' => (!silent.has('claude') ? 'ready' : isMissing(silent.get('claude')) ? 'noProgram' : 'noAnswer'),
    /** Whether any open session of a tool answers. */
    isReached: (tool: OtherTool): boolean => (tool === 'pi' ? open.inPi : open.inCopilot).length > 0,
    /** Where a closed session has to be continued. */
    foldersOf: (sessionId: string): string[] => { const id = joiner.personForSession(sessionId); return id === null ? [] : foldersFor(id) },
    folderOf: (sessionId: string): string | null => store.config().people.map((p) => joiner.lastSession(p.id, 'claude')).find((s) => s?.sessionId === sessionId)?.cwd ?? null,
    /** Nobody is running before the first look. */
    states: () => (states.length > 0 ? states : currentPeople().map((p): PersonState => ({ personId: p.id, status: 'offline', sessions: [] }))),
    running: () => running,
    warnings,
    subscribe(fn: (e: TowerEvent) => void): () => void {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
  }
  return collector
}
