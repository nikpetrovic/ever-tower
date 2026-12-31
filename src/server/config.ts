import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import { z } from 'zod'
import type { Person } from '../shared/types.ts'

export interface RepoConfig {
  name: string
  path: string
  /** Missing in projects without a liaison. */
  liaisonAgent?: string
  /** Only the folder itself and its worktrees belong to it, not other projects below it. */
  exact?: true
}

/** Without `agent`, or with null, someone gets the sessions of the project that were started without an agent. */
export interface Member extends Person { agent?: string | null; /** Works in another tool now, but came from the project's Claude Code, and keeps their place there. */ moved?: true; /** Their history is gone, so new sessions aren't theirs. */ lost?: true; /** The project in whose folder their sessions run, when that isn't their own, as for an auditor. */ worksFrom?: string }

export interface PiConfig {
  dir: string
  /** Where open sessions with the add-on can be reached. */
  linkDir: string
  /** Who works in which folder. Folders below it don't count. With `sessions`, only those are theirs. */
  people: { path: string; person: string; sessions?: string[] }[]
}

export interface CopilotConfig { dir: string; /** Where open sessions with the add-on can be reached. */ linkDir: string }

export interface Config {
  port: number
  claudeDir: string
  dataDir: string
  repos: RepoConfig[]
  people: Member[]
  pi?: PiConfig
  copilot?: CopilotConfig
  /** The user's own roles. Without it, the roles that come with EverTower aren't offered either. */
  rolesDir?: string
  /** Where files with workflows are found. Without one, a folder in `dataDir`. */
  workflowsDir?: string
  /** Where EverTower's MCP servers in Claude Code can be reached. */
  claudeLinkDir?: string
  /** Sessions that were given to someone, in any tool. This comes before every other rule. Null when that person was removed: then it is nobody's. */
  owners?: Record<string, string | null>
}

const text = z.string().min(1)
const schema = z.object({
  port: z.number().int().min(1).max(65535),
  claudeDir: text,
  dataDir: text,
  repos: z.array(z.object({ name: text, path: text, liaisonAgent: text.optional() })).default([]),
  people: z.array(z.object({ id: text, repo: text, role: text, name: text, photo: text, character: text.optional(), agent: text.optional() })).default([]),
  pi: z.object({ dir: text, linkDir: text, people: z.array(z.object({ path: text, person: text })) }).optional(),
  copilot: z.object({ dir: text, linkDir: text }).optional(),
  rolesDir: text.optional(),
  workflowsDir: text.optional(),
  claudeLinkDir: text.optional(),
})

function checkPeople(file: string, repos: RepoConfig[], people: Member[], inPi: string[]): void {
  const missing = inPi.find((id) => !people.some((p) => p.id === id))
  if (missing) throw new Error(`${file}: "${missing}" works in pi, but is not in people`)
  const stranger = people.find((p) => !inPi.includes(p.id) && !repos.some((r) => r.name === p.repo))
  if (stranger) throw new Error(`${file}: ${stranger.name} belongs to "${stranger.repo}", which is not in repos`)
  for (const repo of repos) {
    const own = people.filter((p) => !inPi.includes(p.id) && p.repo === repo.name)
    if (own.length === 0) throw new Error(`${file}: ${repo.name} needs someone in people`)
    const agents = own.map((p) => p.agent ?? (p.role === 'liaison' ? repo.liaisonAgent : undefined))
    const second = agents.findIndex((a, i) => agents.indexOf(a) !== i)
    if (second >= 0) throw new Error(`${file}: ${own[agents.indexOf(agents[second])]!.name} and ${own[second]!.name} would get the same sessions. Give one of them an "agent".`)
  }
}

/** What applies on a computer where nobody has written a settings file. The tools' own variables say where their folders are. */
export const defaults = (env: NodeJS.ProcessEnv = process.env): Partial<z.input<typeof schema>> => ({
  port: 4317, claudeDir: env.CLAUDE_CONFIG_DIR || '~/.claude', dataDir: 'data',
  pi: { dir: env.PI_CODING_AGENT_DIR || '~/.pi', linkDir: '~/.ever-tower/pi', people: [] },
  copilot: { dir: env.COPILOT_HOME || '~/.copilot', linkDir: '~/.ever-tower/copilot' },
  rolesDir: '~/.ever-tower/roles', claudeLinkDir: '~/.ever-tower/claude',
})

/** The user's own settings. Not part of the repo. */
export const SETTINGS_FILE = join(import.meta.dirname, '../../ever-tower.config.json')
/** One named on the command line has to exist, and is used as it is. */
export const loadSettings = (file?: string): Config => (file ? loadConfig(resolve(file)) : loadConfig(SETTINGS_FILE, defaults()))

/** With defaults, the file is optional and only needs what differs from them. */
export function loadConfig(file: string, defaults?: Partial<z.input<typeof schema>>): Config {
  const written: unknown = defaults && !existsSync(file) ? {} : JSON.parse(readFileSync(file, 'utf8'))
  const isObject = typeof written === 'object' && written !== null && !Array.isArray(written)
  const parsed = schema.safeParse(isObject ? { ...defaults, ...written } : written)
  if (!parsed.success) throw new Error(`${file}: ${z.prettifyError(parsed.error)}`)
  const toPath = (p: string) => (p === '~' || p.startsWith('~/') ? resolve(homedir(), p.slice(2)) : resolve(dirname(file), p))
  const { repos, people, port, claudeDir, dataDir, pi, copilot, rolesDir, workflowsDir, claudeLinkDir } = parsed.data
  const inPi = pi?.people.map((p) => p.person) ?? []
  checkPeople(file, repos, people, inPi)
  return {
    port,
    claudeDir: toPath(claudeDir),
    dataDir: toPath(dataDir),
    repos: repos.map((r) => ({ ...r, path: toPath(r.path) })),
    people: people.map((p) => (inPi.includes(p.id) ? { ...p, tool: 'pi' as const } : p)),
    ...(pi && { pi: { dir: toPath(pi.dir), linkDir: toPath(pi.linkDir), people: pi.people.map((p) => ({ ...p, path: toPath(p.path) })) } }),
    ...(copilot && { copilot: { dir: toPath(copilot.dir), linkDir: toPath(copilot.linkDir) } }),
    ...(rolesDir && { rolesDir: toPath(rolesDir) }),
    ...(claudeLinkDir && { claudeLinkDir: toPath(claudeLinkDir) }),
    ...(workflowsDir && { workflowsDir: toPath(workflowsDir) }),
  }
}

/** Not someone whose work a successor does now. */
export const isCurrent = (p: Person): boolean => !p.former

/** Whether someone takes part in what their project does in Claude Code, such as the liaison's notes. A candidate doesn't yet. */
export const isInProject = (p: Member): boolean => !p.candidate && (!p.tool || p.moved === true)

/** Who a pi session belongs to: the one it was given to, or else the one who has its folder. */
export function piPersonFor(config: Config, sessionId: string, cwd: string | null): string | null {
  const people = config.pi?.people ?? []
  const owner = config.owners?.[sessionId]
  if (owner !== undefined) return owner
  return (people.find((p) => p.sessions?.includes(sessionId)) ?? people.find((p) => !p.sessions && p.path === cwd))?.person ?? null
}

/** Where the coordinator's sessions run: outside all projects, so that it takes no project's side. */
export const COORDINATION = 'coordination'
export const coordinationDir = ({ dataDir }: Pick<Config, 'dataDir'>): string => join(resolve(dataDir), 'coordinator')

const WORKTREES = `.claude${sep}worktrees${sep}`

/** The innermost project counts. */
export function repoForPath(config: Config, cwd: string): RepoConfig | null {
  const around = config.repos.filter((r) => cwd === r.path || cwd.startsWith(r.path + sep + (r.exact ? WORKTREES : '')))
  return around.toSorted((a, b) => b.path.length - a.path.length)[0] ?? null
}

/** The project a session works for: that of its person, or else of its folder. Someone in pi may have one that isn't in the list. */
export function projectOf(config: Config, sessionId: string, cwd: string | null): string | null {
  const person = config.owners?.[sessionId] ?? (cwd === null || repoForPath(config, cwd) ? null : piPersonFor(config, sessionId, cwd))
  return config.people.find((p) => p.id === person)?.repo ?? (cwd === null ? null : repoForPath(config, cwd)?.name ?? null)
}
/** Every project that can have a workflow. */
export const projectsOf = (config: Config): string[] =>
  [...new Set([...config.repos.filter((r) => !r.path.startsWith(resolve(config.dataDir) + sep)).map((r) => r.name), ...config.people.filter((p) => isCurrent(p) && !p.candidate && p.role === 'worker').map((p) => p.repo)])]
