/** Starts an auditor for one project beside this one: npm run audit security ever-news */
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'

const TOWER = resolve(import.meta.dirname, '..')
const SUFFIX = '-auditor.md'
const types = readdirSync(join(TOWER, '.claude/agents')).filter((f) => f.endsWith(SUFFIX)).map((f) => f.slice(0, -SUFFIX.length)).sort()

function stop(problem: string): never {
  console.error(`${problem}\n\nUsage: npm run audit <type> <project>\nTypes: ${types.join(', ')}\nProject: a folder beside ${basename(TOWER)}, such as ever-news`)
  process.exit(1)
}

const [type, project] = process.argv.slice(2)
if (!type || !project) stop('Please name the type of audit and the project.')
if (!types.includes(type)) stop(`There is no auditor "${type}".`)
const path = resolve(TOWER, '..', project)
if (project !== basename(path) || !existsSync(path)) stop(`There is no project "${project}".`)

// "--add-dir" takes every word up to the next option, so the task comes last.
const { error, status } = spawnSync('claude', [
  '--add-dir', path, '--agent', `${type}-auditor`, '--name', `${type.replaceAll('-', ' ')} auditor ${project}`, `Audit the project ${project} in ${path}`,
], { cwd: TOWER, stdio: 'inherit' })
if (error) stop(`Claude Code could not be started: ${error.message}`)
process.exit(status ?? 1)
