import { existsSync, lstatSync, mkdirSync, readdirSync, readlinkSync, realpathSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { agentNameOf, ROLE_ACCESS } from '../shared/roles.ts'
import type { RoleText } from '../shared/types.ts'

/** A folder with roles, and the place where Claude Code finds it. */
export interface RoleFolder { dir: string; link: string }
export interface RoleFolders { /** Come with EverTower. */ included: RoleFolder; /** The user's own. */ own: RoleFolder }

const INCLUDED = resolve(import.meta.dirname, '../../roles')
export const roleFolders = (claudeDir: string, rolesDir: string, included = INCLUDED): RoleFolders => ({
  included: { dir: included, link: join(claudeDir, 'agents/ever-tower') }, own: { dir: rolesDir, link: join(claudeDir, 'agents/ever-tower-own') },
})

/** Whether Claude Code finds the roles in this folder. */
export function isLinked({ dir, link }: RoleFolder): boolean {
  try {
    return realpathSync(link) === realpathSync(dir)
  } catch {
    return false
  }
}

export type Linked = { state: 'new' | 'there' } | { state: 'moved'; before: string } | { state: 'taken'; by: string }
/** Only for the setup, which the user runs. Never touches anything but a link of this name, and leaves one that leads to another EverTower. */
export function linkFolder(folder: RoleFolder, isOwn: boolean): Linked {
  const { dir, link } = folder
  const found = lstatSync(link, { throwIfNoEntry: false })
  if (found && !found.isSymbolicLink()) return { state: 'taken', by: link }
  if (isLinked(folder)) return { state: 'there' }
  const before = found && resolve(dirname(link), readlinkSync(link))
  if (before && !isOwn && existsSync(before)) return { state: 'taken', by: before }
  if (before) unlinkSync(link)
  mkdirSync(dirname(link), { recursive: true })
  symlinkSync(dir, link, 'junction')
  return before ? { state: 'moved', before } : { state: 'new' }
}

const real = (path: string) => (existsSync(path) ? realpathSync(path) : path)
/** A link in there would lead to itself. */
export function overlapsClaude(dir: string, claudeDir: string): boolean {
  const [a, b] = [real(dir) + sep, real(join(claudeDir, 'agents')) + sep]
  return a.startsWith(b) || b.startsWith(a)
}

/** A folder for roles is small. More than this is someone's whole home folder, for example. */
const MOST_FOLDERS = 300

/** The folder and all below it, also linked ones, since Claude Code looks into them too. Null when there are too many. */
export function foldersIn(dir: string): string[] | null {
  const seen = new Set<string>()
  const waiting = [dir]
  const found: string[] = []
  for (let next = waiting.shift(); next !== undefined; next = waiting.shift()) {
    const at = next
    try {
      const place = realpathSync(at)
      if (seen.has(place)) continue
      seen.add(place)
      const inside = readdirSync(at).toSorted().map((name) => join(at, name)).filter((path) => statSync(path, { throwIfNoEntry: false })?.isDirectory())
      found.push(at)
      waiting.push(...inside)
    } catch {
      // What this user can't open, their agents can't either.
      continue
    }
    if (found.length + waiting.length > MOST_FOLDERS) return null
  }
  return found
}
/** Where the files with roles in these folders really are. */
export const roleFilesIn = (folders: string[]): string[] => folders.flatMap((dir) => readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => join(dir, f))).filter((f) => statSync(f, { throwIfNoEntry: false })?.isFile()).map((f) => realpathSync(f))

/** Claude Code's own agents, which a file of the same name would replace in every project, and EverTower's. */
const RESERVED = ['claude', 'explore', 'plan', 'general-purpose', 'statusline-setup']
export const isReserved = (role: string): boolean => RESERVED.includes(agentNameOf(role).toLowerCase()) || agentNameOf(role).toLowerCase().startsWith('tower-')

/** Null when no file can have this name. */
export const fileNameOf = (role: string): string | null => (/^[a-z0-9][a-z0-9-]*$/.test(agentNameOf(role)) ? `${agentNameOf(role)}.md` : null)

/** Creates the file of a role. Fails when there is one already. */
export function writeRole(dir: string, name: string, description: string, { instructions, access }: RoleText): void {
  const { tools } = ROLE_ACCESS[access]
  const head = [`name: ${agentNameOf(name)}`, `description: ${JSON.stringify(description.replace(/\s+/g, ' ') || name)}`, ...(tools ? [`tools: ${tools.join(', ')}`] : [])]
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  writeFileSync(join(dir, fileNameOf(name)!), `---\n${head.join('\n')}\n---\n\n${instructions.trim()}\n`, { flag: 'wx', mode: 0o600 })
}
