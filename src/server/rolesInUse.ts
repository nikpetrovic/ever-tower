import { existsSync } from 'node:fs'
import { basename, join, resolve, sep } from 'node:path'
import { MAIL_TOOLS, mayWrite, agentNameOf, includedNameOf, isSameRole, needsProjects, SHARED_LIAISON } from '../shared/roles.ts'
import { changedLines } from '../shared/diff.ts'
import { TOOL_NAMES } from '../shared/tools.ts'
import type { Tool } from '../shared/tools.ts'
import { isManIn } from '../shared/portraits.ts'
import type { Lost, NewRole, Obstacle, Person, Returning, Role, RoleFile, RoleUpdate, RunningAgent, SessionChoices } from '../shared/types.ts'
import { placeOf, printOf, readAgentFiles } from './agentFiles.ts'
import type { AgentFile } from './agentFiles.ts'
import { repoForPath } from './config.ts'
import type { Member } from './config.ts'
import type { ActiveRole, PiRole, PiSession } from './piLink.ts'
import { ALL_PI_TOOLS, checkCopilotCandidate, checkCopilotEmployed, checkRole, copilotCandidateCommand, fileFor, freshCommand, GUARD_VERSION, inFolder, isSameName, piCandidateRole, piRoleFor, problemInCopilot, restartCommand } from './roleCheck.ts'
import type { SessionFacts } from './roleCheck.ts'
import { folderProblem } from './places.ts'
import { foldersSeen, isLinked, roleTree, takenBy } from './roleFolders.ts'
import type { RoleFolder, RoleFolders } from './roleFolders.ts'
import type { Store } from './store.ts'
import type { Helper } from './workflows.ts'
import { folderOfProject } from './projectFolders.ts'

interface Deps { store: Store; claudeDir: string; /** EverTower's own folder. */ towerDir?: string; /** Roles outside of Claude Code's own folders. */ folders?: RoleFolders; /** The same roles, where Copilot finds them. */ copilot?: { dir: string; folders?: RoleFolders } }
/** What is needed to start someone new. */
export interface NewStart extends NewRole { agent: string | null; readingTools: string[]; /** Where the session runs. */ folder: string; /** Another folder it may read. */ addDir?: string }

const TOWER = resolve(import.meta.dirname, '../..')
/** Where someone would go on. */
export interface LastPlace { sessionId: string; path: string }
export interface OpenSession { agent: RunningAgent; startedWith: string | null | undefined; pi?: PiSession; /** An open session in Copilot. */ copilot?: { active: ActiveRole | null | undefined; available?: string[] | null | undefined } }

/** Why nobody in this pi session could start any helper. */
const helperProblemInPi = (role: string, session: PiSession | undefined): Obstacle | null =>
  !session ? { reason: `The worker’s pi session isn’t open, so EverTower can’t tell whether a ${role} would work there.`, ways: [{ title: 'Open it', steps: [{ text: 'Start the worker’s session. This continues by itself.' }] }] }
    : !session.helpers ? { reason: 'The EverTower add-on in the worker’s pi session is too old to start helpers.', ways: [{ title: 'Update the add-on', steps: [{ text: 'Run this in a terminal.', command: inFolder(TOWER, 'npm run setup') }, { text: 'Type /reload in the pi session. This continues by itself.' }] }] }
      : null
/** pi gets the instructions from EverTower, so a changed file only counts once the user has seen it. */
const changedSince = (role: string): Obstacle => ({ reason: `The instructions of the ${role} have changed since you saved this workflow.`, ways: [{ title: 'Use the new ones', steps: [{ text: `Read them in Roles. Then open this workflow, click “Edit”, look at the new instructions and accept them.` }] }] })
const PENDING: Obstacle = { reason: 'The role isn’t applied in this session yet. EverTower tries again every few seconds.', ways: [{ title: 'If this stays', steps: [{ text: 'Type /reload in the pi session.' }] }] }

const NO_PROJECTS: Obstacle = { reason: 'The safety check isn’t finished: the add-on in pi doesn’t know your projects yet. EverTower tries again every few seconds.', ways: [{ title: 'If this stays', steps: [{ text: 'Type /reload in the pi session.' }] }] }

const NOT_APPROVED: Obstacle = { reason: 'You haven’t approved the instructions of this role yet.', ways: [{ title: 'Approve them', steps: [{ text: 'Read them in the profile, then click “Use this version”.' }] }] }

const stillOpen = ({ name }: Member, { agent }: OpenSession): Obstacle => ({
  reason: `${name} still has the session “${agent.name}” open in ${TOOL_NAMES[agent.tool ?? 'claude']}.`,
  ways: [{ title: 'Close it first', steps: [{ text: `To take knowledge along, ask ${name} there to write a short handover note in the project.` }, { text: agent.tool === 'pi' ? 'Type /quit in its console. This window then continues by itself.' : 'Type /exit in its console. This window then continues by itself.' }] }],
})
/** All a candidate gets, as far as the role has them. */
const READING_TOOLS = ['Read', 'Grep', 'Glob']
const readingToolsOf = (file: AgentFile | null) => READING_TOOLS.filter((t) => !file || ((!file.tools || file.tools.includes(t)) && !file.denied.includes(t)))

/** Without projects, this role would only be a label. */
const onlyFromPage = (role: string): Obstacle | null => (!needsProjects(role) ? null : { reason: `A ${role} needs projects to work for, which are chosen when EverTower starts the session.`, ways: [{ title: 'Start one in EverTower', steps: [{ text: isSameRole(role, SHARED_LIAISON) ? 'Open “Connected projects” in the menu, choose the group, and click “Add shared liaison”.' : 'Click “New candidate” in the menu, choose the role “coordinator”, and then the projects.' }] }] })

const roleFile = (file: AgentFile): RoleFile => ({ path: file.path, tools: file.tools, instructions: file.instructions, print: printOf(file) })

/** Answers whether people really have the roles EverTower shows. */
export function createRolesInUse({ store, claudeDir, towerDir = TOWER, folders, copilot }: Deps) {
  const agentsIn = (path: string) => join(path, '.claude/agents')
  const personal = join(claudeDir, 'agents')
  /** What was read since the last `forget`, so that one look at everyone reads each folder once. */
  let known = new Map<string, AgentFile[]>()
  let problems = new Map<string, string>()
  /** The same for where they really are: each file is compared with all others, for every role. */
  let places = new Map<string, string>()
  const realPlace = (path: string): string => {
    const place = places.get(path) ?? placeOf(path)
    places.set(path, place)
    return place
  }
  const read = (dir: string): AgentFile[] => {
    const files = known.get(dir) ?? readAgentFiles([dir], (path, reason) => problems.set(path, `Can't read the agent file ${path}: ${reason}`))
    known.set(dir, files)
    return files
  }
  /** Which of two files with the same name Claude Code takes isn't certain, so neither counts. */
  const withClashes = (files: AgentFile[], all: AgentFile[]): AgentFile[] => files.map((f) => {
    const other = f.unclear ? undefined : all.find((x) => isSameName(x.name, f.name) && realPlace(x.path) !== realPlace(f.path))
    return other ? { ...f, unclear: `there is another role with this name in ${other.path}. Rename one of them.` } : f
  })
  const withProblem = (files: AgentFile[], problem: string | null): AgentFile[] => (problem ? files.map((f) => ({ ...f, unclear: f.unclear ?? problem })) : files)
  /** Everything Claude Code finds from this folder on. */
  const seenFrom = (dir: string): { files: AgentFile[]; problem: string | null } => {
    const dirs = foldersSeen(dir)
    return { files: (dirs ?? [dir]).flatMap(read), problem: dirs ? null : `There are too many folders in ${dir}, so EverTower can’t tell what is in there.` }
  }
  /** What `npm run setup` would say instead of adding the link. */
  const setupProblemOf = (folder: RoleFolder, isOwn: boolean, tool: 'claude' | 'copilot' = 'claude', toolDir = claudeDir): string | null => {
    const problem = folderProblem(tool, toolDir) ?? (isOwn ? folderProblem('roles', folder.dir) : null)
    const by = takenBy(folder, isOwn)
    return problem ?? (by === null ? null : by === folder.link ? `${by} is already something else.` : `${folder.link} leads to another EverTower: ${by}. If you don’t need that, remove this link.`)
  }
  const readFolder = (source: 'included' | 'own'): { files: AgentFile[]; /** Why something could be hidden in there. */ problem: string | null } => {
    const folder = folders?.[source]
    if (!folder || !existsSync(folder.dir)) return { files: [], problem: null }
    const isFound = isLinked(folder)
    const { folders: dirs, problem } = roleTree(folder.dir)
    const setupProblem = isFound ? null : setupProblemOf(folder, source === 'own')
    const files = dirs.flatMap(read).map((f) => ({ ...f, source, ...(!isFound && { unlinked: true as const }), ...(setupProblem && { setupProblem }) }))
    return { files: withProblem(files, problem), problem: isFound ? problem : null }
  }
  /** Copilot has links of its own, and doesn't read Claude Code's personal folder. */
  const inCopilot = (f: AgentFile): AgentFile => {
    if (!f.source) return { ...f, notInCopilot: 'elsewhere' }
    const folder = copilot?.folders?.[f.source]
    if (!folder || isLinked(folder)) return f
    const problem = setupProblemOf(folder, f.source === 'own', 'copilot', copilot!.dir)
    return { ...f, notInCopilot: 'setup', ...(problem && { copilotSetupProblem: problem }) }
  }
  /** Claude Code sees the personal folder and all that is linked there as one. */
  const shared = (): AgentFile[] => {
    const [own, included, seen] = [readFolder('own'), readFolder('included'), seenFrom(personal)]
    const ours = [...own.files, ...included.files]
    const isOurs = ({ path }: AgentFile) => ours.some((x) => realPlace(x.path) === realPlace(path))
    // One of EverTower's links may still lead to an earlier folder. Its roles aren't offered, but Claude Code finds them.
    const earlier = Object.values(folders ?? {}).filter((f: RoleFolder) => !isLinked(f)).map(({ link }) => realPlace(link) + sep)
    const isEarlier = ({ path }: AgentFile) => earlier.some((dir) => realPlace(path).startsWith(dir))
    const theirs = seen.files.filter((f) => !isOurs(f) && !isEarlier(f))
    const all = [...ours, ...seen.files]
    const files = [...own.files, ...theirs, ...included.files].flatMap((f) => withClashes([f], f.unlinked ? all.filter((x) => !isEarlier(x)) : all))
    return withProblem(files, own.problem ?? included.problem ?? seen.problem).map(inCopilot)
  }
  const firstOfEach = (files: AgentFile[]): AgentFile[] => files.filter((f, i) => files.findIndex((x) => isSameName(x.name, f.name)) === i)
  /** In a project, its own file always comes first, as long as it is certain that both have the same name. */
  const filesFor = (path: string): AgentFile[] => {
    const projects = new Set([agentsIn(path), agentsIn(repoForPath(store.config(), path)?.path ?? path)])
    const levels = [...[...projects].filter((dir) => dir !== personal).map(seenFrom), { files: shared(), problem: null }]
    // What can't be seen in the project could come before everything else.
    const problem = levels.find((l) => l.problem)?.problem ?? null
    const files = withProblem(levels.flatMap((l) => withClashes(l.files, l.files)), problem)
    return firstOfEach(files.map((f) => {
      const other = f.unclear ? undefined : files.find((x) => x.name !== f.name && isSameName(x.name, f.name))
      return other ? { ...f, unclear: `the name differs from the one in ${other.path} only in upper and lower case. Rename one of them.` } : f
    }))
  }
  /** Of several projects at once, only to say where the roles are. */
  const filesOfAll = (projects: string[]): AgentFile[] => firstOfEach([...[...new Set(projects)].filter((dir) => dir !== personal).map(seenFrom).flatMap((l) => withProblem(withClashes(l.files, l.files), l.problem)), ...shared()])
  const copilotStateOf = (file: AgentFile): NonNullable<Role['copilot']> => {
    const problem = problemInCopilot(file) ?? (file.notInCopilot === 'elsewhere' ? 'Its file is in a folder that only Claude Code reads. Move it into the folder for your own roles.' : null)
    if (problem) return { state: 'no', note: problem }
    if (file.notInCopilot) return { state: 'setup', ...(file.copilotSetupProblem && { note: `The setup can’t do it yet: ${file.copilotSetupProblem}` }) }
    const notes = [file.tools?.includes('WebSearch') && 'It can open web pages there, but has no search engine.', file.tools && !file.tools.includes('send_message') && 'It can’t write to other agents there. For that, add send_message to its tools.'].filter((n) => typeof n === 'string')
    return { state: 'ready', ...(notes.length > 0 && { note: notes.join(' ') }) }
  }
  const pathOf = (person: Member) => folderOfProject(store, person.repo) ?? ''
  const repoLiaison = (person: Member) => store.config().repos.find((r) => r.name === person.repo)?.liaisonAgent
  const agentOf = (person: Member) => person.agent ?? (person.role === 'liaison' ? repoLiaison(person) : undefined) ?? null
  /** Someone in Claude Code whose session is closed, as if it were open. */
  const asIfOpen = (person: Member, last: LastPlace | null): OpenSession => {
    const path = last?.path ?? store.config().repos.find((r) => r.name === person.worksFrom)?.path ?? pathOf(person)
    return { startedWith: agentOf(person), agent: { sessionId: last?.sessionId ?? '?', name: person.name, project: basename(path), path, status: 'offline' } }
  }
  const factsOf = ({ agent, startedWith, pi, copilot: inUse }: OpenSession): SessionFacts => {
    const repo = repoForPath(store.config(), agent.path)
    return { tool: agent.tool ?? 'claude', sessionId: agent.sessionId, path: agent.path, project: repo?.name ?? agent.project, startedWith, ...(repo?.liaisonAgent && { liaisonAgent: repo.liaisonAgent }), ...(pi && { pi }), ...(inUse && { copilot: inUse }) }
  }
  // A worker needs no file, and most people are workers.
  const filesOf = (role: string, session: OpenSession) => (isSameRole(role, 'worker') ? [] : filesFor(session.agent.path))
  const check = (role: string, session: OpenSession) => checkRole(role, factsOf(session), filesOf(role, session))
  /** The settings file may name another agent for someone. That is then their role. */
  const roleOf = (person: Member) => (!person.added && person.agent ? person.agent : person.role)
  /** What the file says now. Null when nobody could get the role from it. */
  const currentFile = (role: string, session: OpenSession): AgentFile | null => {
    const file = isSameRole(role, 'worker') ? undefined : fileFor(role, factsOf(session), filesOf(role, session))
    return file && !file.unclear ? file : null
  }
  const approvedFile = (person: Member): AgentFile | null => {
    const approved = store.approvedRole(person.id)
    return approved && isSameRole(approved.role, roleOf(person)) ? approved.file : null
  }
  /** In pi someone has the version the user approved, whatever the file says now. Null when there is none yet. */
  const filesInUse = (person: Member, session: OpenSession): AgentFile[] | null => {
    if (!session.pi || !currentFile(roleOf(person), session)) return filesOf(roleOf(person), session)
    const approved = approvedFile(person)
    return approved && [approved]
  }
  /** Null for no role. Undefined when their role can't be applied: the session then keeps what it has, so that no limit is lost. */
  const wanted = (person: Member | undefined, session: OpenSession): PiRole | null | undefined => {
    if (!person) return null
    const files = filesInUse(person, session)
    const role = !files || checkRole(roleOf(person), factsOf(session), files) ? undefined : piRoleFor(roleOf(person), factsOf(session), files)
    // Whatever is wrong with the role: until they are employed, they only read.
    return person.candidate ? piCandidateRole(roleOf(person), role ?? null) : role
  }

  /** The projects a coordinator reads. */
  const dirsOf = (person: Member): string[] => store.covers(person.id).flatMap((name) => folderOfProject(store, name) ?? [])
  /** The last session of someone in Copilot, as if it were open. Nothing is known about what it can do. */
  const inCopilotAgain = (person: Member, last: LastPlace | null): OpenSession => {
    const { agent } = asIfOpen(person, last)
    return { startedWith: null, agent: { ...agent, tool: 'copilot' } }
  }

  /** They work in another tool now, but an old Copilot session is open again, maybe without their role. */
  const hasLeftOpen = (person: Member, { agent }: OpenSession) => agent.tool === 'copilot' && person.tool !== 'copilot'

  return {
    check,
    wanted,
    /** Call before each look, so that changed files are seen. */
    forget(): void {
      known = new Map()
      places = new Map()
      problems = new Map()
    },
    warnings: (): string[] => [...problems.values()],
    /** Why the role of someone isn't real: in their open session, or in the one that would be continued. */
    problemOf(person: Member, open: OpenSession | null, last: LastPlace | null): Obstacle | null {
      // What a closed session outside Claude Code can do isn't known. Nothing can be sent to it either.
      if (!open && person.tool) return null
      const session = open ?? asIfOpen(person, last)
      if (person.candidate && session.copilot) return checkCopilotCandidate(roleOf(person), factsOf(session), filesOf(roleOf(person), session), dirsOf(person), true)
      if (!session.pi) return hasLeftOpen(person, session) && check(roleOf(person), session) ? stillOpen(person, session) : check(roleOf(person), session)
      if (session.pi.guard && !session.pi.guard.rules) return NO_PROJECTS
      const files = filesInUse(person, session)
      const problem = files ? checkRole(roleOf(person), factsOf(session), files) : NOT_APPROVED
      if (problem) return problem
      return (wanted(person, session)?.print ?? null) === (session.pi.role?.print ?? null) ? null : PENDING
    },
    /** Only for a candidate in Copilot: what the user still has to do before they can be employed. */
    problemOfEmploying(person: Member, open: OpenSession | null, last: LastPlace | null): Obstacle | null {
      const session = open ?? inCopilotAgain(person, last)
      return checkCopilotEmployed(roleOf(person), factsOf(session), filesOf(roleOf(person), session), dirsOf(person))
    },
    /** Opens the session of a candidate in Copilot again, still only for reading. */
    restartCandidate(person: Member, last: LastPlace): string | null {
      const session = inCopilotAgain(person, last)
      return copilotCandidateCommand(last.path, currentFile(roleOf(person), session)?.name, dirsOf(person), last.sessionId)
    },
    /** Someone's history is gone: why, and how a new person can take over. */
    lostOf(person: Member, last: LastPlace): Obstacle {
      const session = asIfOpen(person, last)
      const role = roleOf(person)
      const file = currentFile(role, session)
      const reason = `${person.name} can’t come back: the history of the last session is gone.`
      // Without its file, a new session would have no role either.
      if (!file && !isSameRole(role, 'worker')) return { reason, ways: check(role, session)?.ways ?? [] }
      return { reason, ways: [{ title: 'Let someone new take over', steps: [
        { text: 'Run this in a terminal. It starts a new session, which knows nothing of the old one.', command: freshCommand(person.tool ?? 'claude', last.path, file?.name, person.worksFrom && pathOf(person)) },
        { text: `It appears as a new agent. Open it, and choose “Successor of ${person.name}” under “Who is it?”.` },
      ] }] }
    },
    /** What the user has to approve before it is used. */
    updateOf(person: Member, session: OpenSession): RoleUpdate | null {
      const file = session.pi ? currentFile(roleOf(person), session) : null
      const before = file && approvedFile(person)
      if (!file || (before && printOf(before) === printOf(file))) return null
      return {
        print: printOf(file), isFirst: !before, path: file.path, pathBefore: before?.path ?? null, tools: file.tools, toolsBefore: before?.tools ?? null,
        lines: changedLines(before?.instructions ?? '', file.instructions), obstacle: checkRole(roleOf(person), factsOf(session), [file]),
      }
    },
    /** From now on someone has this version of their role. False when the file says something else by now, or wouldn't work. */
    approve(person: Member, session: OpenSession, print: string): boolean {
      const file = session.pi ? currentFile(roleOf(person), session) : null
      if (!file || printOf(file) !== print || checkRole(roleOf(person), factsOf(session), [file])) return false
      store.approveRole(person.id, roleOf(person), file)
      return true
    },
    /** Whether someone can get another role now. */
    problemOfChange(person: Member, role: string, open: OpenSession[], last: LastPlace | null, restart: string | undefined): Obstacle | null {
      if (needsProjects(role) && !isSameRole(role, person.role)) return onlyFromPage(role)
      if (person.tool === 'copilot') {
        const { agent } = asIfOpen(person, last)
        const own = open.filter((s) => s.agent.tool === 'copilot')
        return (own.length > 0 ? own : [{ startedWith: null, agent: { ...agent, tool: 'copilot' as const } }]).map((s) => check(role, s)).find((p) => p !== null) ?? null
      }
      const left = open.find((s) => hasLeftOpen(person, s) && check(role, s))
      if (left) return stillOpen(person, left)
      if (!person.tool) {
        const problem = (open.length > 0 ? open : [asIfOpen(person, last)]).map((s) => check(role, s)).find((p) => p !== null)
        // The session is nobody's once it has another agent, until the user says who it is.
        return !problem ? null : { ...problem, ways: problem.ways.map((w) => (w.steps.some((s) => s.command) ? { ...w, steps: [...w.steps, { text: `It then appears as a new agent. Open it, and choose ${person.name} under “Who is it?”.` }] } : w)) }
      }
      if (open.length === 0 && !isSameRole(role, 'worker')) {
        return { reason: `${person.name} is offline, so EverTower can’t tell whether this role would work.`, ways: restart ? [{ title: `Start ${person.name} first`, steps: [{ text: 'Run this in a terminal, then choose the role again.', command: restart }] }] : [] }
      }
      return open.map((s) => check(role, s)).find((p) => p !== null) ?? null
    },
    choicesFor(session: OpenSession, owner: Person | null, returning: { person: Member; open: OpenSession | null }[], lost: Member[], canBeNew: boolean): SessionChoices {
      const { agent, startedWith } = session
      const files = filesFor(agent.path)
      const facts = factsOf(session)
      const listed: Pick<Role, 'name' | 'description'>[] = store.roles()
      // An agent with instructions of its own has a role, also when it isn't in the list yet.
      const isNew = startedWith && !agent.tool && !listed.some((r) => checkRole(r.name, facts, files) === null)
      const all = isNew ? [{ name: startedWith, description: files.find((f) => f.name === startedWith)?.description ?? '' }, ...listed] : listed
      const own = all.find((r) => checkRole(r.name, facts, files) === null)?.name
      const taken: Obstacle | null = canBeNew || !owner ? null : agent.tool
        ? { reason: `This session is ${owner.name}’s. Someone else needs a session of their own.`, ways: [{ title: 'Start one', steps: [{ text: 'Run this in a terminal. It then appears as a new agent.', command: freshCommand(agent.tool, agent.path) }] }] }
        : { reason: `This session stays ${owner.name}’s: it is the only one they can go on in, you have said that it is theirs, or you have written to them there. Someone else needs a session of their own.`, ways: [{ title: 'Start one', steps: [
          { text: 'Run this in a terminal, and write a first message there.', command: freshCommand('claude', agent.path, startedWith ?? undefined) },
          { text: `If it doesn’t appear as a new agent, open the profile of ${owner.name} and click “This is someone else…” at the new session.` },
        ] }] }
      return {
        agent, owner: owner?.name ?? null,
        roles: all.map(({ name, description }) => {
          const file = currentFile(name, session)
          return { name, description, obstacle: onlyFromPage(name) ?? checkRole(name, facts, files) ?? taken, ...(file && { file: roleFile(file) }) }
        }),
        successors: lost.map((p): Lost => {
          const file = session.pi ? currentFile(roleOf(p), session) : null
          const problem = checkRole(roleOf(p), facts, files)
          // The settings file may name an agent for someone. Its limits are the new one's too.
          const role = !problem && checkRole(p.role, facts, files) === null ? p.role : roleOf(p)
          return {
            id: p.id, name: p.name, role, isMan: isManIn(p.photo) ?? store.isMan(p.id),
            obstacle: problem, ...(file && { file: roleFile(file) }),
          }
        }),
        returning: returning.flatMap(({ person: p, open }): Returning[] => {
          const home: Tool = p.tool ?? 'claude'
          const isMove = home !== (agent.tool ?? 'claude')
          const who = { id: p.id, name: p.name, ...(isMove && { movesFrom: home }) }
          // Within Claude Code the session decides the role.
          if (!agent.tool && !isMove) return (p.added || own === roleOf(p)) && !open && own ? [{ ...who, role: own, obstacle: checkRole(own, facts, files) }] : []
          const file = session.pi && !approvedFile(p) ? currentFile(roleOf(p), session) : null
          return [{ ...who, role: p.role, obstacle: open ? stillOpen(p, open) : checkRole(roleOf(p), facts, (session.pi && filesInUse(p, session)) || files), ...(file && { file: roleFile(file) }) }]
        }),
      }
    },
    /** Whether someone new could get exactly what this lost person has. The settings file may name another agent for them, with other limits. */
    canMeetSuccessor: (person: Member): boolean => isSameRole(roleOf(person), person.role) && pathOf(person) !== '' && store.roles().some((r) => r.name === person.role),
    /** Whether someone in this tool and folder could start a helper with this role. `inPi` is their open session there. */
    helperFor(role: string, tool: Tool, path: string, inPi?: PiSession, print?: string): Helper {
      const session: OpenSession = { startedWith: null, agent: { sessionId: '?', name: role, project: basename(path), path, status: 'offline', ...(tool !== 'claude' && { tool }) }, ...(inPi && { pi: inPi }) }
      const file = currentFile(role, session)
      const found = { agent: file?.name ?? null, path: file?.path ?? null, tools: file?.tools ?? null, text: file && `Tools: ${file.tools?.join(', ') ?? 'all'}\n\n${file.instructions}` }
      const given = file && piRoleFor(role, factsOf(session), [file])
      if (tool === 'pi') {
        const obstacle = helperProblemInPi(role, inPi) ?? check(role, session) ?? (print !== undefined && print !== given?.print ? changedSince(role) : null)
        return { ...found, print: given?.print ?? null, obstacle, ...(file && given && !obstacle && { inPi: { ...given, name: file.name } }) }
      }
      // As if it were started already: only what is wrong with the role itself counts.
      const started: OpenSession = { ...session, startedWith: file?.name ?? null, ...(file && tool === 'copilot' && { copilot: { active: { name: file.name, path: file.path, tools: file.tools } } }) }
      return { ...found, print: given?.print ?? null, obstacle: check(role, started) }
    },
    /** In the project, unless someone already runs in another folder and works for the project from there. */
    forNew: (project: string, folder = project): NewStart[] => store.roles().map(({ name, description }) => {
      const session: OpenSession = { startedWith: null, agent: { sessionId: '?', name, project: basename(folder), path: folder, status: 'offline' } }
      const file = currentFile(name, session)
      return { name, description, obstacle: check(name, { ...session, startedWith: file?.name ?? null }), folder, ...(folder !== project && { addDir: project }), tools: file ? file.tools : null, agent: file?.name ?? null, readingTools: readingToolsOf(file) }
    }),
    /** Someone new in a pi session. Before there is one, only what is wrong with the role itself counts. */
    forPi: (path: string, open?: OpenSession): NewRole[] => store.roles().map(({ name, description }) => {
      const session: OpenSession = open ?? { startedWith: null, agent: { sessionId: '?', name, project: basename(path), path, status: 'offline', tool: 'pi' }, pi: { sessionId: '?', cwd: path, name: null, busy: false, takesRoles: true, guard: { version: GUARD_VERSION, rules: null, safeGuard: false }, tools: ALL_PI_TOOLS, role: null } }
      const file = currentFile(name, session)
      return { name, description, obstacle: check(name, session), tools: file?.tools ?? null, ...(file && { file: roleFile(file) }) }
    }),
    /** Someone new in Copilot, each with the command that opens a session for them. */
    forCopilot: (path: string, dirs: string[], open?: OpenSession): NewRole[] => store.roles().map(({ name, description }) => {
      const session: OpenSession = open ?? { startedWith: null, agent: { sessionId: '?', name, project: basename(path), path, status: 'offline', tool: 'copilot' } }
      const file = currentFile(name, session)
      const command = copilotCandidateCommand(path, file?.name, dirs)
      return { name, description, obstacle: checkCopilotCandidate(name, factsOf(session), filesOf(name, session), dirs), tools: file?.tools ?? null, ...(command && { command }) }
    }),
    /** Files the user has put into the folder for own roles become roles by themselves, once. */
    adopt(): void {
      for (const { name, description, unclear } of readFolder('own').files) {
        if (unclear || name.length > 40 || store.roles().some((r) => agentNameOf(r.name) === name.toLowerCase())) continue
        store.offerOwnRole({ id: `own:${name.toLowerCase()}`, name: name.replaceAll('-', ' '), description: description.slice(0, 500) })
      }
    },
    /** The roles, each with the place of its instructions. */
    withFiles(roles: Role[]): Role[] {
      const { repos } = store.config()
      // EverTower's own folder has short versions of the auditors, which nobody finds elsewhere.
      const files = filesOfAll(repos.filter((r) => r.path !== towerDir).map((r) => agentsIn(r.path)))
      const names = (role: string) => (isSameRole(role, 'liaison') ? [...repos.flatMap((r) => r.liaisonAgent ?? `${r.name}-liaison`), 'liaison'] : [agentNameOf(role)]).concat(includedNameOf(role))
      const withFile = (r: Role): Role => {
        // In this order: what a project or the user has comes before what is included.
        const file = names(r.name).flatMap((n) => files.find((f) => f.name.toLowerCase() === n.toLowerCase()) ?? [])[0]
        return { ...r, file: file?.path ?? null, ...(file?.unlinked && { needsSetup: true }), ...(file?.setupProblem && { setupProblem: file.setupProblem }), ...(file?.source && { source: file.source }), ...(file && copilot && { copilot: copilotStateOf(file) }) }
      }
      return roles.map((r) => (isSameRole(r.name, 'worker') ? r : withFile(r)))
    },
    /** Whether someone may write to the others, as far as the file of their role says. */
    mailOf(person: Member, path: string): 'none' | 'old' | null {
      const [role, { repo }] = [roleOf(person), person]
      if (isSameRole(role, 'worker')) return null
      const liaisonAgent = store.config().repos.find((r) => r.name === repo)?.liaisonAgent
      const file = fileFor(role, { tool: 'claude', sessionId: '', path, project: repo, startedWith: undefined, ...(liaisonAgent && { liaisonAgent }) }, filesFor(path))
      if (!file) return null
      const isForbidden = file.denied.some((t) => [...MAIL_TOOLS, 'SendMessage', 'mcp__ever-tower'].includes(t))
      return isForbidden || !mayWrite(file.tools) ? 'none' : file.tools && !MAIL_TOOLS.every((t) => file.tools!.includes(t)) ? 'old' : null
    },
    restart: restartCommand,
  }
}
