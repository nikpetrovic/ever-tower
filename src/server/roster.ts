import { randomUUID } from 'node:crypto'
import { basename, dirname } from 'node:path'
import type { Person } from '../shared/types.ts'
import { repoForPath } from './config.ts'
import type { Config, Member, RepoConfig } from './config.ts'
import type { Store } from './store.ts'

/** Someone the user has added on the page. They stay in the database when removed, so that nothing is lost. */
export interface AddedRow { id: string; path: string; /** Null for sessions without an agent. */ agent: string | null; tool: 'claude' | 'pi'; repo: string; role: string; name: string; photo: string; /** Only in pi. Empty for someone added before sessions were kept, who has the whole folder. */ sessions: string[] }

export interface Found { path: string; agent: string | null; tool: 'claude' | 'pi'; sessionId: string }

/** The settings file and the added people together. */
export function withAdded(config: Config, rows: AddedRow[]): Config {
  const people = rows.map(({ id, repo, role, name, photo, agent, tool }): Member => ({ id, repo, role, name, photo, added: true, ...(tool === 'pi' ? { tool } : { agent }) }))
  const paths = new Map(rows.filter((r) => r.tool === 'claude' && !config.repos.some((x) => x.path === r.path)).map((r) => [r.path, r.repo]))
  const inPi = rows.filter((r) => r.tool === 'pi').map((r) => ({ path: r.path, person: r.id, ...(r.sessions.length > 0 && { sessions: r.sessions }) }))
  return {
    ...config,
    people: [...config.people, ...people],
    repos: [...config.repos, ...[...paths].map(([path, name]): RepoConfig => ({ name, path, exact: true }))],
    ...(config.pi && { pi: { ...config.pi, people: [...config.pi.people, ...inPi] } }),
  }
}

/** Who a session of this project belongs to: the one with its agent. A session with an agent of nobody is nobody's, so that it can be added. */
export function memberFor(config: Config, repo: RepoConfig, agent: string | null): Member | null {
  const own = config.people.filter((p) => p.tool !== 'pi' && p.repo === repo.name)
  const agentOf = (p: Member) => (p.agent === undefined && p.role === 'liaison' ? repo.liaisonAgent : p.agent)
  return own.find((p) => (agentOf(p) ?? null) === agent) ?? null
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

/** Adds an agent for good. Someone who was removed before comes back with the same messages. */
export function addPerson(store: Store, { sessionId, ...found }: Found, { name, role, photo }: Pick<Person, 'name' | 'role' | 'photo'>): Person {
  const config = store.config()
  const repo = found.tool === 'claude' ? repoForPath(config, found.path) : null
  const place = { ...found, path: repo?.path ?? found.path }
  const before = store.findAdded({ ...place, sessionId })
  const sessions = found.tool === 'pi' ? before?.sessions.length === 0 ? [] : [...new Set([...before?.sessions ?? [], sessionId])] : []
  const row = { ...place, sessions, id: before?.id ?? randomUUID(), repo: before?.repo ?? repo?.name ?? projectName(config, place.path), role, name, photo }
  store.transaction(() => {
    store.saveAdded(row)
    joinGroup(store, row.id, role)
  })
  return store.people().find((p) => p.id === row.id)!
}
