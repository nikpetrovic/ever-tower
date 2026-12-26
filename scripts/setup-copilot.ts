/** Connects GitHub Copilot to EverTower: npm run setup:copilot. The user runs it, once and after EverTower's add-on has changed. */
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

/** The first version this was tested with. */
const NEEDED = [1, 0, 129] as const
const ADD_ON = resolve(import.meta.dirname, '../copilot/ever-tower')
const target = join(process.env.COPILOT_HOME || join(homedir(), '.copilot'), 'extensions/ever-tower')

function stop(problem: string): never {
  console.error(problem)
  process.exit(1)
}
const quiet = (command: string, ...args: string[]) => spawnSync(command, args, { encoding: 'utf8' })
const run = (command: string, ...args: string[]) => spawnSync(command, args, { stdio: 'inherit' }).status === 0

function version(): number[] | null {
  const { status, stdout } = quiet('copilot', '--version')
  const found = status === 0 ? /(\d+)\.(\d+)\.(\d+)/.exec(stdout) : null
  return found && found.slice(1).map(Number)
}
function isNewEnough(v: number[]): boolean {
  const i = NEEDED.findIndex((n, at) => n !== v[at])
  return i < 0 || v[i]! > NEEDED[i]!
}

const before = version()
if (!before) stop('GitHub Copilot is not installed. Install it with "brew install --cask copilot-cli", then run this again.')
if (!isNewEnough(before)) {
  console.log(`Updating GitHub Copilot ${before.join('.')}…`)
  const isFromBrew = quiet('brew', 'list', '--cask', 'copilot-cli').status === 0
  const isUpdated = isFromBrew ? run('brew', 'upgrade', '--cask', 'copilot-cli') : run('copilot', 'update')
  const now = version()
  if (!isUpdated || !now || !isNewEnough(now)) stop(`Copilot could not be updated to ${NEEDED.join('.')} or newer. Nothing else was changed.`)
}

if (!run('copilot', 'config', 'experimental', 'true')) stop('Copilot’s add-ons could not be switched on. Nothing was copied.')
mkdirSync(target, { recursive: true })
cpSync(ADD_ON, target, { recursive: true })
console.log(`
Done. The add-on is in ${target}

Now start "copilot" in one of your projects. The first time, it asks whether to
launch the extension "user:ever-tower". Choose "always allow" for the folder
above your projects. The session then appears in EverTower as a new agent.
Sessions that are open already need a restart.`)
