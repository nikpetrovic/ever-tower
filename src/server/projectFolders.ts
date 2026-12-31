import { realpathSync } from 'node:fs'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { COORDINATION, projectsOf, repoForPath } from './config.ts'
import { folderProblem, toFolder } from './places.ts'
import { projectName } from './roster.ts'
import type { Store } from './store.ts'

/** Where a project is, also when its agents only work in pi or Copilot. */
export function folderOfProject(store: Store, name: string): string | undefined {
  const { repos, people, pi } = store.config()
  const isOwn = (id: string) => people.some((p) => p.id === id && p.repo === name)
  return repos.find((r) => r.name === name)?.path ?? pi?.people.find((p) => isOwn(p.person))?.path ?? store.sessionsIn('copilot').find((s) => isOwn(s.person))?.path
}

/** Names of all projects someone can be met in. */
export const projectsToMeetIn = (store: Store): string[] => projectsOf(store.config()).filter((name) => name !== COORDINATION && folderOfProject(store, name) !== undefined)

export interface ProjectPlace { project: string; path: string }

/** The project in a folder the user has chosen, or why there can't be one. */
export function placeIn(store: Store, folder: string): ProjectPlace | string {
  const path = toFolder(folder)
  const problem = folderProblem('project', path)
  if (problem) return problem
  const config = store.config()
  const data = realPath(config.dataDir)
  if (path === data || path.startsWith(data + sep)) return 'EverTower keeps its own data in there. Choose the folder of a project.'
  const known = repoForPath(config, path)
  return known ? { project: known.name, path: known.path } : { project: projectName(config, path), path }
}

/** As programs see it that run there. The folder itself may not exist yet. */
export const realPath = (dir: string): string => {
  try {
    return realpathSync(resolve(dir))
  } catch {
    return dirname(resolve(dir)) === resolve(dir) ? resolve(dir) : join(realPath(dirname(resolve(dir))), basename(dir))
  }
}
