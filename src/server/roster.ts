import { randomUUID } from 'node:crypto'
import { basename, dirname } from 'node:path'
import type { Person } from '../shared/types.ts'
import { repoForPath } from './config.ts'
import type { Config, Member, RepoConfig } from './config.ts'
import type { Store } from './store.ts'

/** Someone the user has added on the page. They stay in the database when removed, so that nothing is lost. */
export interface AddedRow { id: string; path: string; /** Null for sessions without an agent. */ agent: string | null; tool: 'claude' | 'pi'; repo: string; role: string; name: string; photo: string; /** Only those in pi. Empty for someone added before sessions were kept, who has the whole folder. */ sessions: string[] }

export interface Found { path: string; agent: string | null; tool: 'claude' | 'pi'; sessionId: string }

export type Tool = 'claude' | 'pi'
export interface OwnedSession { session: string; person: string; tool: Tool; path: string }

/** The settings file and the added people together, everyone in the tool they work in now. */
export function withAdded(config: Config, rows: AddedRow[], owned: OwnedSession[] = [], homes: ReadonlyMap<string, Tool> = new Map()): Config {
  const all = [...config.people, ...rows.map(({ id, repo, role, name, photo, agent, tool }): Member => ({ id, repo, role, name, photo, added: true, ...(tool === 'pi' && { tool }), agent }))]
  const people = all.map(({ tool, agent, ...p }): Member => {
    const home = homes.get(p.id) ?? tool ?? 'claude'
    // The settings file may name an agent for someone, which stays their role in pi.
    // Someone from its pi list has none there, but in Claude Code their sessions have the agent of their role.
    if (!p.added && tool === 'pi' && home === 'claude' && agent === undefined && p.role !== 'worker' && p.role !== 'liaison') return { ...p, agent: p.role }
    const known = agent === undefined || (p.added && home === 'pi') ? {} : { agent }
    return { ...p, ...known, ...(home === 'pi' && { tool: home }), ...(home === 'pi' && tool !== 'pi' && { moved: true as const }) }
  })
  const own = owned.filter((s) => people.some((p) => p.id === s.person))
  const paths = new Map(rows.filter((r) => r.tool === 'claude' && !config.repos.some((x) => x.path === r.path)).map((r) => [r.path, r.repo]))
  const known: Config = { ...config, repos: [...config.repos, ...[...paths].map(([path, name]): RepoConfig => ({ name, path, exact: true }))] }
  // Someone from pi may bring a folder that wasn't a project so far.
  const more = new Map(own.filter((s) => s.tool === 'claude' && !repoForPath(known, s.path)).map((s) => [s.path, people.find((p) => p.id === s.person)!.repo]))
  const inPi = Map.groupBy(own.filter((s) => s.tool === 'pi'), (s) => JSON.stringify([s.person, s.path]))
  const isInPi = (id: string) => homes.get(id) !== 'claude'
  return {
    ...config, people,
    repos: [...known.repos, ...[...more].map(([path, name]): RepoConfig => ({ name, path, exact: true }))],
    ...(owned.length > 0 && { owners: Object.fromEntries(owned.map((s) => [s.session, own.includes(s) ? s.person : null])) }),
    ...(config.pi && { pi: { ...config.pi, people: [
      ...config.pi.people.filter((p) => isInPi(p.person)),
      ...rows.filter((r) => r.tool === 'pi' && isInPi(r.id) && r.sessions.length === 0).map((r) => ({ path: r.path, person: r.id })),
      ...[...inPi.values()].map((all) => ({ path: all[0]!.path, person: all[0]!.person, sessions: all.map((s) => s.session) })),
    ] } }),
  }
}

/** Who a session of this project belongs to: the one with its agent. A session with an agent of nobody, or of more than one after a move, is nobody's, so that the user says who it is. */
export function memberFor(config: Config, repo: RepoConfig, agent: string | null): Member | null {
  const own = config.people.filter((p) => p.tool !== 'pi' && p.repo === repo.name)
  const agentOf = (p: Member) => (p.agent === undefined && p.role === 'liaison' ? repo.liaisonAgent : p.agent)
  const [first, ...others] = own.filter((p) => (agentOf(p) ?? null) === agent)
  return first && others.length === 0 ? first : null
}

/** The folder's name, with the one above it when another project has the same. */
function projectName(config: Config, path: string): string {
  const known = config.repos.find((r) => r.path === path)?.name
    ?? config.people.find((p) => config.pi?.people.some((x) => x.person === p.id && x.path === path))?.repo
  const isTaken = config.repos.some((r) => r.name === basename(path)) || config.people.some((p) => p.repo === basename(path))
  return known ?? (isTaken ? `${basename(dirname(path))}/${basename(path)}` : basename(path))
}

/** Puts someone into the first conversations made for their role, if the user still has them. */
function joinGroup(store: Store, id: string, role: string): void {
  const group = role === 'liaison' ? 'liaisons' : 'updates'
  for (const c of store.conversations().filter((x) => x.id === 'liaisons' || x.id === 'updates')) {
    const others = (c.members as string[]).filter((m) => m !== id)
    store.saveConversation({ ...c, members: c.id === group ? [...others, id] : others })
  }
}

/** False for people of the settings file. */
export function changeRole(store: Store, id: string, role: string): boolean {
  return store.transaction(() => {
    if (!store.setRoleOf(id, role)) return false
    joinGroup(store, id, role)
    return true
  })
}

/** The agent alone no longer says whose session it is once two people have the same one. */
function claim(store: Store, person: string, { sessionId: session, path, agent, tool }: Found): void {
  const repo = repoForPath(store.config(), path)
  if (tool === 'claude' && (!repo || memberFor(store.config(), repo, agent)?.id !== person)) store.giveSession({ session, person, tool, path })
}

/** Adds an agent for good. Someone who was removed before comes back with the same messages. `others` are the sessions of whoever has the same agent now. */
export function addPerson(store: Store, { sessionId, ...found }: Found, { name, role, photo }: Pick<Person, 'name' | 'role' | 'photo'>, others: OwnedSession[] = []): Person {
  const config = store.config()
  const repo = found.tool === 'claude' ? repoForPath(config, found.path) : null
  const place = { ...found, path: repo?.path ?? found.path }
  const before = store.findAdded({ ...place, sessionId })
  // Someone from before sessions were kept has the whole folder in pi.
  const hasFolder = before?.tool === 'pi' && before.sessions.length === 0
  const sessions = found.tool === 'pi' && !hasFolder ? [sessionId] : []
  const row = { ...place, sessions, id: before?.id ?? randomUUID(), repo: before?.repo ?? repo?.name ?? projectName(config, place.path), role, name, photo }
  store.transaction(() => {
    others.forEach(store.giveSession)
    store.saveAdded(row)
    // Someone who was removed may come back in the other tool.
    if (before) store.setHome(row.id, found.tool)
    if (before && found.tool === 'claude') store.setAgentOf(row.id, found.agent)
    claim(store, row.id, { ...found, sessionId })
    joinGroup(store, row.id, role)
  })
  return store.people().find((p) => p.id === row.id)!
}

/** Someone goes on in another session. `before` is everything they worked in until now, when they come from the other tool: it stays theirs. `others` as in `addPerson`. */
export function continueIn(store: Store, { id }: Person, found: Found, { role, before, others }: { role: string; before: OwnedSession[] | null; others: OwnedSession[] }): void {
  const { sessionId, path, agent, tool } = found
  store.transaction(() => {
    others.forEach(store.giveSession)
    before?.forEach(store.giveSession)
    if (before) store.setHome(id, tool)
    if (before || tool === 'pi') store.giveSession({ session: sessionId, person: id, tool, path })
    if (tool === 'pi') return
    if (!store.roles().some((r) => r.name === role)) store.saveRole({ id: randomUUID(), name: role, description: '' })
    store.setAgentOf(id, agent)
    claim(store, id, found)
  })
  if (tool === 'claude' && !before) changeRole(store, id, role)
}
