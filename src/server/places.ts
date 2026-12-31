import { execFile } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { isDeepStrictEqual, promisify } from 'node:util'
import { TOOL_NAMES } from '../shared/tools.ts'
import { roleTree } from './roleFolders.ts'
import type { FolderKind, OtherTool, Tool } from '../shared/tools.ts'
import type { FolderList, Place, TowerEvent } from '../shared/types.ts'
import { defaults } from './config.ts'
import type { Config } from './config.ts'
import { piAgentDir } from './pi.ts'

const ROOT = resolve(import.meta.dirname, '../..')
const LOOK_EVERY_MS = 5000
const PS_LIMIT_MS = 3000
/** The server ends with this when it should be started again. */
export const RESTART_CODE = 75

/** Where the add-on of a tool comes from, and where the tool loads it. */
export const addOnOf = (tool: OtherTool, dir: string): { from: string; to: string } => (tool === 'pi'
  ? { from: join(ROOT, 'pi/ever-tower.ts'), to: join(piAgentDir(dir), 'extensions/ever-tower.ts') }
  : { from: join(ROOT, 'copilot/ever-tower/extension.mjs'), to: join(dir, 'extensions/ever-tower/extension.mjs') })

/** Something every folder of the tool has once it has been used. */
const SIGNS: Readonly<Record<Tool, string[]>> = {
  claude: ['projects', 'settings.json', 'agents'], pi: ['sessions', 'settings.json', 'auth.json', 'extensions'], copilot: ['session-state', 'config.json', 'settings.json'],
}
const isFolder = (path: string) => statSync(path, { throwIfNoEntry: false })?.isDirectory() === true
const isUsedBy = (tool: Tool, dir: string) => SIGNS[tool].some((name) => existsSync(join(tool === 'pi' ? piAgentDir(dir) : dir, name)))

/** Which of the tools run, from the command lines of all programs. Nothing else of them is kept. */
export function toolsIn(commands: string): Set<string> {
  return new Set(commands.split('\n').flatMap((line) => {
    const [program = '', script = ''] = line.trim().split(/\s+/)
    const names = [basename(program), ...(/^node$/.test(basename(program)) ? [basename(script).replace(/\.m?js$/, '')] : [])]
    return names.filter((n) => n === 'pi' || n === 'copilot')
  }))
}
export const listPrograms = async (): Promise<string> =>
  (await promisify(execFile)('ps', ['-axo', 'args='], { timeout: PS_LIMIT_MS, maxBuffer: 20 * 1024 * 1024 })).stdout

interface Deps { config: Config; /** Whether Claude Code has answered. */ claude: () => Extract<Place['state'], 'ready' | 'noProgram' | 'noAnswer'>; /** Whether an open session of a tool answers. */ isReached: (tool: OtherTool) => boolean; programs?: () => Promise<string> }
export type Places = ReturnType<typeof createPlaces>

/** Where EverTower looks for agents, and what it finds there. */
export function createPlaces({ config, claude, isReached, programs = listPrograms }: Deps) {
  const listeners = new Set<(e: TowerEvent) => void>()
  let running = new Set<string>()
  let last: Place[] = []
  let timer: NodeJS.Timeout | undefined

  const stateIn = (tool: OtherTool, dir: string): Place['state'] => {
    if (!isFolder(dir)) return 'missing'
    const { from, to } = addOnOf(tool, dir)
    if (!existsSync(to)) return 'noAddOn'
    return readFileSync(to, 'utf8') === readFileSync(from, 'utf8') ? 'ready' : 'oldAddOn'
  }
  const place = (tool: OtherTool, dir: string): Place => {
    let state: Place['state']
    try {
      state = stateIn(tool, dir)
    } catch {
      state = 'noAnswer'
    }
    return { tool, dir, state, ...(running.has(tool) && !isReached(tool) && { unreached: true as const }) }
  }
  const list = (): Place[] => [
    { tool: 'claude', dir: config.claudeDir, state: claude() },
    ...(config.pi ? [place('pi', config.pi.dir)] : []),
    ...(config.copilot ? [place('copilot', config.copilot.dir)] : []),
  ]
  const look = async (): Promise<void> => {
    // Without an answer, the page only doesn't say that something is running.
    running = await programs().then(toolsIn, () => new Set<string>())
    const now = list()
    if (isDeepStrictEqual(now, last)) return
    last = now
    listeners.forEach((fn) => fn({ type: 'places', places: now }))
  }
  return {
    list, look,
    start(): void {
      const next = async () => {
        await look().catch((error: unknown) => console.error(error))
        if (timer) timer = setTimeout(next, LOOK_EVERY_MS)
      }
      timer = setTimeout(next, 0)
    },
    stop(): void {
      clearTimeout(timer)
      timer = undefined
    },
    subscribe(fn: (e: TowerEvent) => void): () => void {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
  }
}

const [GROUP_WRITES, OTHERS_WRITE, STICKY] = [0o020, 0o002, 0o1000]
/** What the tools run or obey. */
const POWERFUL = ['settings.json', 'settings.local.json', 'config.json', 'agents', 'hooks', 'commands', 'skills', 'plugins', 'extensions']

/** Whether only this user, or the system, can change something. On Linux, users often have a group of their own. */
function isPrivate(path: string, uid: number, isAbove = false): boolean {
  const info = statSync(path, { throwIfNoEntry: false })
  if (!info) return true
  if (info.uid !== uid && !(isAbove && info.uid === 0)) return false
  // In a sticky folder, such as the one for temporary files, nobody can replace what belongs to others.
  if (isAbove && (info.mode & STICKY) !== 0) return true
  return (info.mode & OTHERS_WRITE) === 0 && ((info.mode & GROUP_WRITES) === 0 || info.gid === uid || (isAbove && info.uid === 0))
}
/** Whoever can change the folder, or replace it from above, could have programs run as this user. */
function isSafe(dir: string, uid: number): boolean {
  const above = (path: string): string[] => (dirname(path) === path ? [] : [dirname(path), ...above(dirname(path))])
  return [dir, ...POWERFUL.map((name) => join(dir, name))].every((path) => isPrivate(path, uid)) && above(realpathSync(dir)).every((path) => isPrivate(path, uid, true))
}

/** Why a folder can't be used for a tool, in words for the user, or null. */
export function folderProblem(tool: FolderKind, dir: string, uid = process.getuid?.()): string | null {
  if (!isFolder(dir)) return `There is no folder ${dir}`
  // An agent would read everything in there, and could change it once employed.
  if (tool === 'project' && `${homedir()}${sep}`.startsWith(dir === sep ? sep : `${dir}${sep}`)) return 'Open the folder of one project.'
  const own = tool === 'pi' ? piAgentDir(dir) : dir
  const roles = tool === 'roles' ? roleTree(dir) : null
  if (roles?.problem) return roles.problem
  const isOpen = () => roles !== null && ![...roles.folders, ...roles.files].every((path) => isPrivate(path, uid!))
  if (uid !== undefined && isFolder(own) && (![dir, own].every((path) => isSafe(path, uid)) || isOpen())) return `EverTower can’t use ${dir}, because other accounts on this computer could change something in it, and agents would then run it as you.`
  if (tool === 'roles' || tool === 'workflows' || tool === 'project') return null
  return isUsedBy(tool, dir) ? null : `This doesn’t look like the folder of ${TOOL_NAMES[tool]}. It should contain ${SIGNS[tool].slice(0, 2).map((s) => `“${s}”`).join(' or ')}.`
}

/** People may write "~", and may copy a path with spaces around it. A link counts as what it leads to now. */
export const toFolder = (typed: string): string => {
  const path = typed.trim()
  const folder = path === '~' || path.startsWith('~/') ? join(homedir(), path.slice(2)) : resolve('/', path)
  return existsSync(folder) ? realpathSync(folder) : folder
}

/** macOS asks the user before a program may look into these. */
const PROTECTED = new Set(['Desktop', 'Documents', 'Downloads', 'Library', 'Movies', 'Music', 'Pictures'].map((name) => join(homedir(), name)))

/** Whether a tool has kept sessions in a folder. More certain than what `folderProblem` asks for. */
function hasSessionsOf(tool: FolderKind, dir: string): boolean {
  if (tool === 'roles' || tool === 'workflows' || PROTECTED.has(dir)) return false
  try {
    if (tool === 'project') return existsSync(join(dir, '.git'))
    if (tool === 'pi') return readdirSync(join(piAgentDir(dir), 'sessions')).some((name) => name.startsWith('--'))
    // Named after the path of a project. Other programs have a folder called "projects" too.
    if (tool === 'claude') return readdirSync(join(dir, 'projects')).some((name) => name.startsWith('-'))
    return isFolder(join(dir, 'session-state'))
  } catch {
    return false
  }
}
const isFolderIn = (dir: string, name: string): boolean => {
  try {
    return isFolder(join(dir, name))
  } catch {
    return false
  }
}

/** The folders in a folder, or in the nearest one above it that exists. Those of the tool come first, hidden ones last. */
export function listFolders(tool: FolderKind, asked: string): FolderList {
  const dir = isFolder(asked) || dirname(asked) === asked ? asked : null
  if (dir === null) return listFolders(tool, dirname(asked))
  const folders = readdirSync(dir).filter((name) => isFolderIn(dir, name)).map((name) => ({ name, fits: hasSessionsOf(tool, join(dir, name)) }))
  const rank = ({ name, fits }: (typeof folders)[number]) => (fits ? 0 : name.startsWith('.') ? 2 : 1)
  return { dir, problem: folderProblem(tool, dir), folders: folders.toSorted((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name)) }
}

/** Puts a folder into the settings file, and leaves everything else there as it is. */
export function saveFolder(file: string, tool: Exclude<FolderKind, 'project'>, dir: string): void {
  const before = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) as Record<string, object> : {}
  const next = tool === 'roles' ? { ...before, rolesDir: dir } : tool === 'workflows' ? { ...before, workflowsDir: dir } : tool === 'claude' ? { ...before, claudeDir: dir } : { ...before, [tool]: { ...defaults()[tool], ...before[tool], dir } }
  // A half-written file would keep EverTower from starting.
  writeFileSync(`${file}.new`, `${JSON.stringify(next, null, 2)}\n`)
  renameSync(`${file}.new`, file)
}

/** Programs that EverTower starts have to use the same folders. */
export function useFolders({ claudeDir, pi }: Config, env: NodeJS.ProcessEnv = process.env): void {
  if (claudeDir !== join(homedir(), '.claude')) env.CLAUDE_CONFIG_DIR = claudeDir
  else delete env.CLAUDE_CONFIG_DIR
  if (pi && piAgentDir(pi.dir) !== join(homedir(), '.pi/agent')) env.PI_CODING_AGENT_DIR = piAgentDir(pi.dir)
  else delete env.PI_CODING_AGENT_DIR
}
