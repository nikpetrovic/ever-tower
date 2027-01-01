import { isLead } from '../shared/lead.ts'
import { randomUUID } from 'node:crypto'
import { basename, dirname } from 'node:path'
import type { Assignment, Person } from '../shared/types.ts'
import { isChat } from '../shared/chat.ts'
import type { Tool } from '../shared/tools.ts'
import { isCurrent, repoForPath } from './config.ts'
import type { Config, Member, RepoConfig } from './config.ts'
import { setGuests } from './meeting.ts'
import type { Store } from './store.ts'

/** Someone the user has added on the page. They stay in the database when removed, so that nothing is lost. */
export interface AddedRow { id: string; path: string; /** Null for sessions without an agent. */ agent: string | null; tool: Tool; repo: string; role: string; name: string; photo: string; /** Only those in pi. Empty for someone added before sessions were kept, who has the whole folder. */ sessions: string[] }

export interface Found { path: string; agent: string | null; tool: Tool; sessionId: string }

export interface OwnedSession { session: string; person: string; tool: Tool; path: string }

/** Someone whose work a new person has taken over. */
export interface Succession { person: string; successor: string; at: string; /** By the user's decision. Otherwise the old history was lost. */ isReplaced?: boolean }
export interface Fates { lost: ReadonlySet<string>; successions: Succession[]; /** Each with the one whose work they would take over. */ candidates?: ReadonlyMap<string, string | null> }

/** The settings file and the added people together, everyone in the tool they work in now. */
export function withAdded(config: Config, rows: AddedRow[], owned: OwnedSession[] = [], homes: ReadonlyMap<string, Tool> = new Map(), { lost, successions, candidates }: Fates = { lost: new Set(), successions: [] }): Config {
  const all = [...config.people, ...rows.map(({ id, repo, role, name, photo, agent, tool }): Member => ({ id, repo, role, name, photo, added: true, ...(tool !== 'claude' && { tool }), agent }))]
  /** An auditor works from EverTower's folder, for another project. */
  const worksFrom = new Map(rows.flatMap((r): [string, string][] => {
    const place = r.tool === 'claude' ? config.repos.find((x) => x.path === r.path)?.name : undefined
    return place && place !== r.repo && config.repos.some((x) => x.name === r.repo) ? [[r.id, place]] : []
  }))
  /** Only while there is somebody to follow. */
  const isAwaited = (id: string | null | undefined): id is string => typeof id === 'string' && lost.has(id) && all.some((p) => p.id === id) && !successions.some((s) => s.person === id)
  const nameOf = (id: string) => all.find((p) => p.id === id)?.name ?? ''
  const fateOf = (id: string): Partial<Member> => {
    const next = successions.find((s) => s.person === id)
    const last = successions.find((s) => s.successor === id && !s.isReplaced)
    const replaces = successions.filter((s) => s.successor === id && s.isReplaced).map((s) => ({ from: s.person, name: nameOf(s.person), at: s.at }))
    return {
      ...(replaces.length > 0 && { replaces }),
      ...(candidates?.has(id) && { candidate: true as const, ...(isAwaited(candidates.get(id)) && { succeeds: candidates.get(id)! }) }), ...(worksFrom.has(id) && { worksFrom: worksFrom.get(id)! }), ...(lost.has(id) && { lost: true }), ...(next && { former: { by: next.successor, name: nameOf(next.successor), at: next.at, ...(next.isReplaced && { replaced: true as const }) } }),
      ...(last && { tookOver: { from: last.person, name: nameOf(last.person), at: last.at } }),
    }
  }
  /** A successor in another tool has the place of the one before in the project. */
  const isFromProject = (id: string): boolean => {
    const before = successions.find((s) => s.successor === id && !s.isReplaced)
    return all.some((p) => p.id === id && !p.tool) || (before !== undefined && isFromProject(before.person))
  }
  const people = all.map((m) => ({ ...m, ...fateOf(m.id) })).map(({ tool, agent, ...p }): Member => {
    const home = homes.get(p.id) ?? tool ?? 'claude'
    // The settings file may name an agent for someone, which stays their role in pi.
    // Someone from its pi list has none there, but in Claude Code their sessions have the agent of their role.
    if (!p.added && tool === 'pi' && home === 'claude' && agent === undefined && p.role !== 'worker' && p.role !== 'liaison') return { ...p, agent: p.role }
    const known = agent === undefined || (p.added && home !== 'claude') ? {} : { agent }
    return { ...p, ...known, ...(home !== 'claude' && { tool: home }), ...(home !== 'claude' && isFromProject(p.id) && { moved: true as const }) }
  })
  const own = owned.filter((s) => people.some((p) => p.id === s.person))
  const paths = new Map(rows.filter((r) => r.tool === 'claude' && !config.repos.some((x) => x.path === r.path)).map((r) => [r.path, r.repo]))
  const known: Config = { ...config, repos: [...config.repos, ...[...paths].map(([path, name]): RepoConfig => ({ name, path, exact: true }))] }
  // Someone from pi may bring a folder that wasn't a project so far.
  const more = new Map(own.filter((s) => s.tool === 'claude' && !repoForPath(known, s.path)).map((s) => [s.path, people.find((p) => p.id === s.person)!.repo]))
  const inPi = Map.groupBy(own.filter((s) => s.tool === 'pi'), (s) => JSON.stringify([s.person, s.path]))
  // Whoever is gone keeps their sessions, but not the folder.
  const hasFolder = (id: string) => (homes.get(id) ?? 'pi') === 'pi' && !people.some((p) => p.id === id && (p.lost || p.former))
  return {
    ...config, people,
    repos: [...known.repos, ...[...more].map(([path, name]): RepoConfig => ({ name, path, exact: true }))],
    ...(owned.length > 0 && { owners: Object.fromEntries(owned.map((s) => [s.session, own.includes(s) ? s.person : null])) }),
    ...(config.pi && { pi: { ...config.pi, people: [
      ...config.pi.people.filter((p) => hasFolder(p.person)),
      ...rows.filter((r) => r.tool === 'pi' && hasFolder(r.id) && r.sessions.length === 0).map((r) => ({ path: r.path, person: r.id })),
      ...[...inPi.values()].map((all) => ({ path: all[0]!.path, person: all[0]!.person, sessions: all.map((s) => s.session) })),
    ] } }),
  }
}

/** Who a session of this project belongs to: the one with its agent. A session with an agent of nobody, or of more than one, is nobody's, so that the user says who it is. The same goes when it could be someone's who works from this folder for another project. Someone lost gets no new ones, but could still have a successor. */
export function memberFor(config: Config, repo: RepoConfig, agent: string | null): Member | null {
  const own = config.people.filter((p) => isCurrent(p) && !p.candidate && !p.tool && (p.worksFrom ?? p.repo) === repo.name)
  const agentOf = (p: Member) => (p.agent === undefined && p.role === 'liaison' ? repo.liaisonAgent : p.agent)
  const [first, ...others] = own.filter((p) => (agentOf(p) ?? null) === agent)
  return first && !first.lost && !first.worksFrom && others.length === 0 ? first : null
}

/** The folder's name, with the one above it when another project has the same. */
export function projectName(config: Config, path: string): string {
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
/** Why someone can't be the research lead of a project: two would have the same queue. */
export function problemOfLead(store: Store, repo: string, role: string, /** They have it already, or take it over. */ except: (string | undefined)[] = []): string | null {
  const lead = isLead(role) ? store.people().find((p) => p.repo === repo && isLead(p.role) && !p.former && !except.includes(p.id)) : undefined
  return lead ? `${lead.name} is already the research lead of ${repo}. A project has only one.` : null
}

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

const placeOf = (store: Store, found: Found): Found => ({ ...found, path: (found.tool === 'claude' && repoForPath(store.config(), found.path)?.path) || found.path })

/** Someone who was removed, and whom the user may mean with this session. */
export const removedBefore = (store: Store, found: Found): AddedRow | undefined => store.findAdded(placeOf(store, found))

/** They come back in their own session, or when the user chooses their photo. Otherwise it is someone new. */
export function comesBack(store: Store, found: Found, photo: string): AddedRow | undefined {
  const before = removedBefore(store, found)
  return before && (store.config().owners?.[found.sessionId] !== undefined || before.photo === photo) ? before : undefined
}

/** Character, gender and a place in the conversations pass on. Everything until now stays with the old one. */
function takeOver(store: Store, old: Person, { id, name, isMan }: { id: string; name: string; isMan: boolean }, at: string, theirs: OwnedSession[], /** They already have a conversation of their own. */ hasChat = false): void {
  theirs.forEach(store.giveSession)
  store.setSuccessor({ person: old.id, successor: id, at })
  for (const person of [old.id, id]) store.setGender(person, isMan)
  if (old.character) store.updatePerson(id, { character: old.character })
  for (const c of store.conversations()) {
    if (c.members === 'all' || !c.members.includes(old.id) || (hasChat && isChat(c) && c.members.length === 1)) continue
    // The old one stays a member, so that their messages stay there too.
    store.saveConversation({ ...c, members: [...c.members, id], name: isChat(c) ? c.name.replaceAll(old.name, () => name) : c.name })
  }
}

/** Someone of the team gets the work of a colleague by the user's decision, and stays who they are. */
export function replaceWith(store: Store, old: Person, { id }: Person, at: string, theirs: OwnedSession[]): void {
  theirs.forEach(store.giveSession)
  store.setSuccessor({ person: old.id, successor: id, at, isReplaced: true })
  for (const c of store.conversations()) {
    if (c.members === 'all' || !c.members.includes(old.id) || c.members.includes(id)) continue
    // A conversation with only the old one stays as it is.
    if (isChat(c) && !c.members.some((m) => m !== old.id && store.people().some((p) => p.id === m && !p.former))) continue
    store.saveConversation({ ...c, members: [...c.members, id] })
  }
}

/** A new person takes over the work of someone who is lost, with the same role and project. */
export function succeed(store: Store, old: Person, found: Found, { name, photo, isMan }: { name: string; photo: string; isMan: boolean }, { role, at, theirs, others }: { role: string; /** Since when the new one does the work. */ at: string; theirs: OwnedSession[]; others: OwnedSession[] }): Person {
  const id = randomUUID()
  const { path, agent, tool } = placeOf(store, found)
  store.transaction(() => {
    others.forEach(store.giveSession)
    store.saveAdded({ id, path, agent, tool, repo: old.repo, role, name, photo, sessions: tool === 'claude' ? [] : [found.sessionId] })
    takeOver(store, old, { id, name, isMan }, at, theirs)
    if (!store.roles().some((r) => r.name === role)) store.saveRole({ id: randomUUID(), name: role, description: '' })
    if (old.assignment) store.setAssignment(id, old.assignment)
    claim(store, id, found)
  })
  return store.people().find((p) => p.id === id)!
}

/** Adds an agent for good. Someone who was removed before may come back with the same messages. `others` are the sessions of whoever has the same agent now. */
export function addPerson(store: Store, { sessionId, ...found }: Found, { name, role, photo, assignment }: Pick<Person, 'name' | 'role' | 'photo'> & { assignment?: Assignment }, others: OwnedSession[] = []): Person {
  const config = store.config()
  const repo = found.tool === 'claude' ? repoForPath(config, found.path) : null
  const place = { ...found, path: repo?.path ?? found.path }
  const before = comesBack(store, { ...found, sessionId }, photo)
  // Someone from before sessions were kept has the whole folder in pi.
  const hasFolder = found.tool === 'pi' && before?.tool === 'pi' && before.sessions.length === 0
  const sessions = found.tool === 'claude' || hasFolder ? [] : [sessionId]
  const row = { ...place, sessions, id: before?.id ?? randomUUID(), repo: before?.repo ?? repo?.name ?? projectName(config, place.path), role, name, photo }
  store.transaction(() => {
    others.forEach(store.giveSession)
    store.saveAdded(row)
    // Someone who was removed may come back in another tool.
    if (before) store.setHome(row.id, found.tool)
    if (before && found.tool === 'claude') store.setAgentOf(row.id, found.agent)
    claim(store, row.id, { ...found, sessionId })
    joinGroup(store, row.id, role)
    if (assignment) store.setAssignment(row.id, assignment)
  })
  return store.people().find((p) => p.id === row.id)!
}

/** Someone the user wants to get to know: in Claude Code in a session EverTower has started, in pi in one the user has. */
export function saveCandidate(store: Store, row: AddedRow, { session, folder, succession }: { session: string; /** Where it runs. An auditor's isn't the project. */ folder: string; succession: { person: string; isMan: boolean } | null }): void {
  store.saveAdded(row)
  store.setCandidate(row.id, session, succession?.person ?? null)
  if (succession) store.setGender(row.id, succession.isMan)
  store.giveSession({ session, person: row.id, tool: row.tool, path: folder })
  if (row.tool !== 'claude') return
  store.setStarted(session, row.agent)
  store.endAttempt(row.id)
}

/** From now on a colleague. In Claude Code they go on in a copy of the old session, in pi in the same one. `others` as in `addPerson`. */
export function employCandidate(store: Store, { id, role, name }: Person, { old, sessionId, path, agent }: { old: string; sessionId: string; path: string; agent: string | null }, assignment: Assignment, others: OwnedSession[], /** Whose work they take over, if that person is still lost. */ before: { person: Person; theirs: OwnedSession[] } | null): void {
  store.transaction(() => {
    others.forEach(store.giveSession)
    if (sessionId !== old) {
      store.giveSession({ session: sessionId, person: id, tool: 'claude', path })
      store.setStarted(sessionId, agent)
      store.retire(old)
      store.endAttempt(id)
    }
    // The colleagues leave, and what was said stays.
    setGuests(store, { id }, [])
    store.endCandidacy(id)
    store.setAssignment(id, assignment)
    // A successor gets the places of the one before instead.
    if (before) takeOver(store, before.person, { id, name, isMan: store.isMan(id) ?? true }, new Date().toISOString(), before.theirs, true)
    else joinGroup(store, id, role)
  })
}

/** Someone goes on in another session. `before` is everything they worked in until now, when they come from another tool: it stays theirs. `others` as in `addPerson`. */
export function continueIn(store: Store, { id }: Person, found: Found, { role, before, others }: { role: string; before: OwnedSession[] | null; others: OwnedSession[] }): void {
  const { sessionId, path, agent, tool } = found
  store.transaction(() => {
    others.forEach(store.giveSession)
    before?.forEach(store.giveSession)
    if (before) store.setHome(id, tool)
    if (before || tool !== 'claude') store.giveSession({ session: sessionId, person: id, tool, path })
    if (tool !== 'claude') return
    if (!store.roles().some((r) => r.name === role)) store.saveRole({ id: randomUUID(), name: role, description: '' })
    store.setAgentOf(id, agent)
    claim(store, id, found)
  })
  if (tool === 'claude' && !before) changeRole(store, id, role)
}
