/** Connects Claude Code, pi and GitHub Copilot to EverTower, whichever is there: npm run setup.
 *  The user runs it, as often as they like: it only adds or updates EverTower's own files, and leaves everything else as it is. */
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { loadSettings } from '../src/server/config.ts'
import { addOnOf, folderProblem } from '../src/server/places.ts'
import { linkFolder, overlapsClaude, roleFolders } from '../src/server/roleFolders.ts'
import type { RoleFolder } from '../src/server/roleFolders.ts'
import { TOOL_NAMES } from '../src/shared/tools.ts'

const { claudeDir, rolesDir: chosen, pi, copilot } = loadSettings()
if (chosen) mkdirSync(chosen, { recursive: true, mode: 0o700 })
/** Where it really is: a link on the way there could lead somewhere else later. */
const rolesDir = chosen && realpathSync(chosen)
const isInstalled = (program: string) => spawnSync(program, ['--version'], { stdio: 'ignore' }).status === 0
const isSame = ({ from, to }: { from: string; to: string }) => existsSync(to) && readFileSync(from, 'utf8') === readFileSync(to, 'utf8')
const SERVER_NAME = 'ever-tower'
const ELSEWHERE = 'If it is somewhere else, choose its folder in EverTower under "Agents on this computer", then run this again.'

function link(title: string, folder: RoleFolder, isOwn: boolean): void {
  const found = linkFolder(folder, isOwn)
  switch (found.state) {
    case 'there': return console.log(`- ${title}: already there, nothing changed.`)
    case 'new': return console.log(`- ${title}: added. ${folder.link} leads to ${folder.dir}`)
    case 'moved': return console.log(`- ${title}: ${folder.link} now leads to ${folder.dir}\n  Before, it led to ${found.before}`)
    case 'taken':
      process.exitCode = 1
      return console.log(`- ${title}: not added, and nothing changed. ${found.by === folder.link ? `${folder.link} is already something else.` : `${folder.link} leads to another EverTower: ${found.by}`}\n  If you don't need that, remove ${folder.link} and run this again.`)
  }
}

/** Both tools read the same files, each through links of its own. */
function linkRoles(tool: 'claude' | 'copilot', dir: string): void {
  if (!rolesDir) return
  const { included, own } = roleFolders(dir, rolesDir)
  link('Roles that come with EverTower', included, false)
  if (overlapsClaude(rolesDir, dir)) return console.log(`- Your own roles: nothing to do. ${TOOL_NAMES[tool]} finds ${rolesDir} by itself.`)
  const problem = folderProblem('roles', rolesDir)
  if (problem) console.log(`- Your own roles: not added. ${problem}`)
  else link('Your own roles', own, true)
}

console.log('Claude Code:')
const claudeProblem = folderProblem('claude', claudeDir)
if (claudeProblem) console.log(`- not set up. ${claudeProblem}\n  You only need this for agents in Claude Code. ${ELSEWHERE}`)
else linkRoles('claude', claudeDir)

/** With Claude Code's own command, so that only its own entry changes. It writes to the user's settings, not to a project. */
function addServer(dir: string): void {
  const title = 'Messages to agents in other tools'
  const claude = (...args: string[]) => spawnSync('claude', ['mcp', ...args], { encoding: 'utf8', cwd: homedir(), env: dir === join(homedir(), '.claude') ? process.env : { ...process.env, CLAUDE_CONFIG_DIR: dir } })
  if (!isInstalled('claude')) return console.log(`- ${title}: not added. The program "claude" was not found.`)
  const server = join(import.meta.dirname, '../claude/server.mjs')
  const before = claude('get', SERVER_NAME)
  const found = before.status === 0 ? before.stdout : null
  if (found?.includes(server) && found.includes(process.execPath)) return console.log(`- ${title}: already there, nothing changed.`)
  if (found && !/[\\/]claude[\\/]server\.mjs/.test(found)) {
    process.exitCode = 1
    return console.log(`- ${title}: not added, and nothing changed. Claude Code already has another MCP server called "${SERVER_NAME}".\n  If you don't need that, run: claude mcp remove ${SERVER_NAME}\n  Then run this again.`)
  }
  if (found) claude('remove', '--scope', 'user', SERVER_NAME)
  const added = claude('add', '--scope', 'user', SERVER_NAME, '--', process.execPath, server)
  if (added.status !== 0) {
    process.exitCode = 1
    return console.log(`- ${title}: not added. ${(added.stderr || added.stdout).trim()}`)
  }
  console.log(`- ${title}: ${found ? 'updated' : 'added'}, as the MCP server "${SERVER_NAME}" in your settings of Claude Code.\n  Close open sessions and continue them. When an agent first uses it, Claude Code asks you. Choose "don't ask again", or it asks every time.\n  To undo it, run: claude mcp remove --scope user ${SERVER_NAME}`)
}
if (!claudeProblem) addServer(claudeDir)

console.log('\npi:')
const piProblem = pi ? folderProblem('pi', pi.dir) : 'It is not in the settings.'
if (pi && !piProblem) {
  const addOn = addOnOf('pi', pi.dir)
  if (isSame(addOn)) console.log('- Add-on: already up to date, nothing changed.')
  else {
    const isUpdate = existsSync(addOn.to)
    mkdirSync(dirname(addOn.to), { recursive: true })
    copyFileSync(addOn.from, addOn.to)
    console.log(`- Add-on: ${isUpdate ? 'updated' : 'added'}. It is in ${addOn.to}\n  Now type /reload in every open pi session. New ones load it by themselves.`)
  }
} else console.log(`- not set up. ${piProblem}\n  ${ELSEWHERE}`)

console.log('\nGitHub Copilot:')
const hasCopilot = copilot !== undefined && isInstalled('copilot')
if (!hasCopilot) console.log('- not set up. The program "copilot" was not found. EverTower can’t connect Copilot inside VS Code, only this program in a terminal: brew install --cask copilot-cli')
else if (isSame(addOnOf('copilot', copilot.dir))) console.log('- Add-on: already up to date, nothing changed. If its sessions don’t appear, run: npm run setup:copilot')
else {
  const { status } = spawnSync(process.execPath, [join(import.meta.dirname, 'setup-copilot.ts')], { stdio: 'inherit', env: { ...process.env, COPILOT_HOME: copilot.dir } })
  if (status !== 0) process.exitCode = 1
}
if (hasCopilot) {
  // The folder is there once Copilot has been used.
  const problem = folderProblem('copilot', copilot.dir)
  if (problem) console.log(`- Roles: not added. ${problem}\n  Start Copilot once, then run this again.`)
  else linkRoles('copilot', copilot.dir)
}
