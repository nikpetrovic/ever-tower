import { existsSync, lstatSync, mkdirSync, readdirSync, readlinkSync, realpathSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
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
    // Its place may be where Claude Code looks anyway.
    if ((realpathSync(dir) + sep).startsWith(realpathSync(dirname(link)) + sep)) return true
    return realpathSync(link) === realpathSync(dir)
  } catch {
    return false
  }
}

/** What is in the place of a link and isn't EverTower's to replace: something else, or a link to another EverTower. */
export function takenBy({ link }: RoleFolder, isOwn: boolean): string | null {
  const found = lstatSync(link, { throwIfNoEntry: false })
  if (!found) return null
  if (!found.isSymbolicLink()) return link
  const before = resolve(dirname(link), readlinkSync(link))
  return !isOwn && existsSync(before) ? before : null
}

export type Linked = { state: 'new' | 'there' } | { state: 'moved'; before: string } | { state: 'taken'; by: string }
/** Only for the setup, which the user runs. Never touches anything but a link of this name, and leaves one that leads to another EverTower. */
export function linkFolder(folder: RoleFolder, isOwn: boolean): Linked {
  const { dir, link } = folder
  const found = lstatSync(link, { throwIfNoEntry: false })
  const by = isLinked(folder) ? null : takenBy(folder, isOwn)
  if (by) return { state: 'taken', by }
  if (isLinked(folder)) return { state: 'there' }
  const before = found && resolve(dirname(link), readlinkSync(link))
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
const MOST_FOLDERS = 1000

export interface RoleTree { /** The folder and all below it. */ folders: string[]; files: string[]; /** Why it can't be told for sure what is in there. */ problem: string | null }
/** Everything in the folder that Claude Code may read. A link could lead anywhere, also later, so none is followed. */
export function roleTree(dir: string): RoleTree {
  const tree: RoleTree = { folders: [], files: [], problem: null }
  const waiting = [dir]
  for (let at = waiting.shift(); at !== undefined; at = waiting.shift()) {
    const here = at
    tree.folders.push(here)
    if (tree.folders.length + waiting.length > MOST_FOLDERS) return { ...tree, problem: `There are too many folders in ${dir}. Please choose one that is only for your roles.` }
    try {
      for (const entry of readdirSync(here, { withFileTypes: true }).toSorted((a, b) => (a.name < b.name ? -1 : 1))) {
        const path = join(here, entry.name)
        if (entry.isDirectory()) waiting.push(path)
        else if (entry.isSymbolicLink()) tree.problem ??= `${path} is a link, and EverTower can’t be sure what it leads to. Put the file or folder itself there.`
        else if (entry.isFile() && entry.name.endsWith('.md')) tree.files.push(path)
      }
    } catch {
      tree.problem ??= `EverTower can’t open ${here}, so it can’t tell what is in there.`
    }
  }
  return tree
}

/** Claude Code's own agents, which a file of the same name would replace in every project, and EverTower's. */
const RESERVED = ['claude', 'explore', 'plan', 'general-purpose', 'statusline-setup']
export const isReserved = (role: string): boolean => RESERVED.includes(agentNameOf(role).toLowerCase()) || agentNameOf(role).toLowerCase().startsWith('tower-')

/** The folders Claude Code looks into, starting from this one, also through links. Null when there are too many. */
export function foldersSeen(dir: string): string[] | null {
  const seen = new Set<string>()
  const waiting = [dir]
  const found: string[] = []
  for (let at = waiting.shift(); at !== undefined; at = waiting.shift()) {
    const here = at
    try {
      const place = realpathSync(here)
      if (seen.has(place)) continue
      seen.add(place)
      found.push(here)
      for (const entry of readdirSync(here, { withFileTypes: true })) {
        if (entry.isDirectory()) waiting.push(join(here, entry.name))
        else if (entry.isSymbolicLink()) waiting.push(...linkedFolder(join(here, entry.name)))
      }
    } catch {
      // Not there, or closed to this user, and so to their agents.
      continue
    }
    if (found.length + waiting.length > MOST_FOLDERS) return null
  }
  return found
}
function linkedFolder(link: string): string[] {
  try {
    const place = realpathSync(link)
    return lstatSync(place).isDirectory() ? [place] : []
  } catch {
    // It leads nowhere, or in a circle.
    return []
  }
}

/** Null when no file can have this name. */
export const fileNameOf = (role: string): string | null => (/^[a-z0-9][a-z0-9-]*$/.test(agentNameOf(role)) ? `${agentNameOf(role)}.md` : null)

/** Creates the file of a role. Fails when there is one already. */
export function writeRole(dir: string, name: string, description: string, { instructions, access }: RoleText): void {
  const { tools } = ROLE_ACCESS[access]
  const head = [`name: ${agentNameOf(name)}`, `description: ${JSON.stringify(description.replace(/\s+/g, ' ') || name)}`, ...(tools ? [`tools: ${tools.join(', ')}`] : [])]
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  writeFileSync(join(dir, fileNameOf(name)!), `---\n${head.join('\n')}\n---\n\n${instructions.trim()}\n`, { flag: 'wx', mode: 0o600 })
}
