import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, resolve, sep } from 'node:path'
import { z } from 'zod'
import type { Person } from '../shared/types.ts'

export interface RepoConfig {
  name: string
  path: string
  liaisonAgent: string
}

export interface PiConfig {
  dir: string
  /** Where open sessions with the add-on can be reached. */
  linkDir: string
  /** Who works in which folder. Folders below it don't count. */
  people: { path: string; person: string }[]
}

export interface Config {
  port: number
  claudeDir: string
  dataDir: string
  repos: RepoConfig[]
  people: Person[]
  pi?: PiConfig
}

const text = z.string().min(1)
const schema = z.object({
  port: z.number().int().min(1).max(65535),
  claudeDir: text,
  dataDir: text,
  repos: z.array(z.object({ name: text, path: text, liaisonAgent: text })).min(1),
  people: z.array(z.object({ id: text, repo: text, role: z.enum(['worker', 'liaison']), name: text, photo: text })),
  pi: z.object({ dir: text, linkDir: text, people: z.array(z.object({ path: text, person: text })) }).optional(),
})

function checkPeople(file: string, repos: RepoConfig[], people: Person[], inPi: string[]): void {
  const missing = inPi.find((id) => !people.some((p) => p.id === id))
  if (missing) throw new Error(`${file}: "${missing}" works in pi, but is not in people`)
  const stranger = people.find((p) => !inPi.includes(p.id) && !repos.some((r) => r.name === p.repo))
  if (stranger) throw new Error(`${file}: ${stranger.name} belongs to "${stranger.repo}", which is not in repos`)
  for (const repo of repos) {
    for (const role of ['worker', 'liaison'] as const) {
      const count = people.filter((p) => !inPi.includes(p.id) && p.repo === repo.name && p.role === role).length
      if (count !== 1) throw new Error(`${file}: ${repo.name} needs exactly one ${role} in people, found ${count}`)
    }
  }
}

export function loadConfig(file: string): Config {
  const parsed = schema.safeParse(JSON.parse(readFileSync(file, 'utf8')))
  if (!parsed.success) throw new Error(`${file}: ${z.prettifyError(parsed.error)}`)
  const toPath = (p: string) => (p === '~' || p.startsWith('~/') ? resolve(homedir(), p.slice(2)) : resolve(dirname(file), p))
  const { repos, people, port, claudeDir, dataDir, pi } = parsed.data
  const inPi = pi?.people.map((p) => p.person) ?? []
  checkPeople(file, repos, people, inPi)
  return {
    port,
    claudeDir: toPath(claudeDir),
    dataDir: toPath(dataDir),
    repos: repos.map((r) => ({ ...r, path: toPath(r.path) })),
    people: people.map((p) => (inPi.includes(p.id) ? { ...p, tool: 'pi' as const } : p)),
    ...(pi && { pi: { dir: toPath(pi.dir), linkDir: toPath(pi.linkDir), people: pi.people.map((p) => ({ ...p, path: toPath(p.path) })) } }),
  }
}

export function repoForPath(config: Config, cwd: string): RepoConfig | null {
  return config.repos.find((r) => cwd === r.path || cwd.startsWith(r.path + sep)) ?? null
}
