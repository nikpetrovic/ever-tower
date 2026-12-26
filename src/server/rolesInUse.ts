import { basename, join } from 'node:path'
import { agentNameOf, isSameRole } from '../shared/roles.ts'
import type { Obstacle, Person, Role, RunningAgent, SessionChoices } from '../shared/types.ts'
import { readAgentFiles } from './agentFiles.ts'
import type { AgentFile } from './agentFiles.ts'
import { repoForPath } from './config.ts'
import type { Member } from './config.ts'
import type { PiRole, PiSession } from './piLink.ts'
import { checkRole, piRoleFor, restartCommand } from './roleCheck.ts'
import type { SessionFacts } from './roleCheck.ts'
import type { Store } from './store.ts'

interface Deps { store: Store; claudeDir: string }
/** Where someone would go on. */
export interface LastPlace { sessionId: string; path: string }
export interface OpenSession { agent: RunningAgent; startedWith: string | null | undefined; pi?: PiSession }

const PENDING: Obstacle = { reason: 'The role isn’t applied in this session yet. EverTower tries again every few seconds.', ways: [{ title: 'If this stays', steps: [{ text: 'Type /reload in the pi session.' }] }] }

/** Answers whether people really have the roles EverTower shows. */
export function createRolesInUse({ store, claudeDir }: Deps) {
  const agentsIn = (path: string) => join(path, '.claude/agents')
  const personal = join(claudeDir, 'agents')
  /** What was read since the last `forget`, so that one look at everyone reads each folder once. */
  let known = new Map<string, AgentFile[]>()
  let problems = new Map<string, string>()
  const read = (dirs: string[]): AgentFile[] => {
    const key = dirs.join('\n')
    const files = known.get(key) ?? readAgentFiles(dirs, (path, reason) => problems.set(path, `Can't read the agent file ${path}: ${reason}`))
    known.set(key, files)
    return files
  }
  const filesFor = (path: string): AgentFile[] => read([...new Set([agentsIn(path), agentsIn(repoForPath(store.config(), path)?.path ?? path), personal])])
  const pathOf = (person: Member) => store.config().repos.find((r) => r.name === person.repo)?.path ?? ''
  const repoLiaison = (person: Member) => store.config().repos.find((r) => r.name === person.repo)?.liaisonAgent
  const agentOf = (person: Member) => person.agent ?? (person.role === 'liaison' ? repoLiaison(person) : undefined) ?? null
  /** Someone in Claude Code whose session is closed, as if it were open. */
  const asIfOpen = (person: Member, last: LastPlace | null): OpenSession => {
    const path = last?.path ?? pathOf(person)
    return { startedWith: agentOf(person), agent: { sessionId: last?.sessionId ?? '?', name: person.name, project: basename(path), path, status: 'offline' } }
  }
  const factsOf = ({ agent, startedWith, pi }: OpenSession): SessionFacts => {
    const repo = repoForPath(store.config(), agent.path)
    return { tool: agent.tool ?? 'claude', sessionId: agent.sessionId, path: agent.path, project: repo?.name ?? agent.project, startedWith, ...(repo?.liaisonAgent && { liaisonAgent: repo.liaisonAgent }), ...(pi && { pi }) }
  }
  // A worker needs no file, and most people are workers.
  const filesOf = (role: string, session: OpenSession) => (isSameRole(role, 'worker') ? [] : filesFor(session.agent.path))
  const check = (role: string, session: OpenSession) => checkRole(role, factsOf(session), filesOf(role, session))
  /** Null for no role. Undefined when their role can't be applied: the session then keeps what it has, so that no limit is lost. */
  const wanted = (person: Person | undefined, session: OpenSession): PiRole | null | undefined => {
    if (!person) return null
    return check(person.role, session) ? undefined : piRoleFor(person.role, factsOf(session), filesOf(person.role, session))
  }

  return {
    check,
    wanted,
    /** Call before each look, so that changed files are seen. */
    forget(): void {
      known = new Map()
      problems = new Map()
    },
    warnings: (): string[] => [...problems.values()],
    /** Why the role of someone isn't real: in their open session, or in the one that would be continued. */
    problemOf(person: Member, open: OpenSession | null, last: LastPlace | null): Obstacle | null {
      // What a closed pi session can do isn't known. Nothing can be sent to it either.
      if (!open && person.tool === 'pi') return null
      const session = open ?? asIfOpen(person, last)
      // The settings file may name another agent for a role.
      const problem = check(!person.added && person.agent ? person.agent : person.role, session)
      if (problem || !session.pi) return problem
      return (wanted(person, session)?.print ?? null) === (session.pi.role?.print ?? null) ? null : PENDING
    },
    /** Whether someone can get another role now. */
    problemOfChange(person: Member, role: string, open: OpenSession[], last: LastPlace | null, restart: string | undefined): Obstacle | null {
      if (person.tool !== 'pi') {
        const problem = check(role, open[0] ?? asIfOpen(person, last))
        // The session is nobody's once it has another agent, until the user says who it is.
        return problem && { ...problem, ways: problem.ways.map((w) => (w.steps.some((s) => s.command) ? { ...w, steps: [...w.steps, { text: `It then appears as a new agent. Open it, and choose ${person.name} under “Who is it?”.` }] } : w)) }
      }
      if (open.length === 0 && !isSameRole(role, 'worker')) {
        return { reason: `${person.name} is offline, so EverTower can’t tell whether this role would work.`, ways: restart ? [{ title: `Start ${person.name} first`, steps: [{ text: 'Run this in a terminal, then choose the role again.', command: restart }] }] : [] }
      }
      return open.map((s) => check(role, s)).find((p) => p !== null) ?? null
    },
    choicesFor(session: OpenSession, owner: Person | null, returning: Person[]): SessionChoices {
      const { agent, startedWith } = session
      const files = filesFor(agent.path)
      const facts = factsOf(session)
      const listed: Pick<Role, 'name' | 'description'>[] = store.roles()
      // An agent with instructions of its own has a role, also when it isn't in the list yet.
      const isNew = startedWith && !listed.some((r) => checkRole(r.name, facts, files) === null)
      const all = isNew ? [{ name: startedWith, description: files.find((f) => f.name === startedWith)?.description ?? '' }, ...listed] : listed
      const own = all.find((r) => checkRole(r.name, facts, files) === null)?.name
      const taken: Obstacle | null = owner && { reason: `This session is ${owner.name}’s, who has this role here. Choose another role for someone else.`, ways: [] }
      return {
        agent, owner: owner?.name ?? null,
        roles: all.map(({ name, description }) => ({ name, description, obstacle: checkRole(name, facts, files) ?? taken })),
        returning: returning.flatMap((p) => {
          // In Claude Code the session decides the role.
          const role = session.pi ? p.role : own
          return role ? [{ id: p.id, name: p.name, role, obstacle: checkRole(role, facts, files) }] : []
        }),
      }
    },
    /** The roles, each with the place of its instructions. */
    withFiles(roles: Role[]): Role[] {
      const { repos } = store.config()
      const files = read([personal, ...repos.map((r) => agentsIn(r.path))])
      const names = (role: string) => (isSameRole(role, 'liaison') ? [...repos.flatMap((r) => r.liaisonAgent ?? `${r.name}-liaison`), 'liaison'] : [agentNameOf(role)])
      return roles.map((r) => (isSameRole(r.name, 'worker') ? r : { ...r, file: files.find((f) => names(r.name).some((n) => n.toLowerCase() === f.name.toLowerCase()))?.path ?? null }))
    },
    restart: restartCommand,
  }
}
