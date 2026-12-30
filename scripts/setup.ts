/** Connects pi and GitHub Copilot to EverTower, whichever is there: npm run setup. The user runs it, once and after an update of EverTower. */
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { loadSettings } from '../src/server/config.ts'
import { addOnOf, folderProblem } from '../src/server/places.ts'

const { pi, copilot } = loadSettings()
const isInstalled = (program: string) => spawnSync(program, ['--version'], { stdio: 'ignore' }).status === 0
const piProblem = pi ? folderProblem('pi', pi.dir) : 'It is not in the settings.'
const hasCopilot = copilot !== undefined && isInstalled('copilot')

if (pi && !piProblem) {
  const { from, to } = addOnOf('pi', pi.dir)
  mkdirSync(dirname(to), { recursive: true })
  copyFileSync(from, to)
  console.log(`pi: done. The add-on is in ${to}\nNow type /reload in every open pi session. New ones load it by themselves.`)
} else console.log(`pi: not set up. ${piProblem}\nIf it is somewhere else, choose its folder in EverTower under "Agents on this computer", then run this again.`)

if (hasCopilot) {
  console.log('\nGitHub Copilot:')
  const { status } = spawnSync(process.execPath, [join(import.meta.dirname, 'setup-copilot.ts')], { stdio: 'inherit', env: { ...process.env, COPILOT_HOME: copilot.dir } })
  if (status !== 0) process.exitCode = 1
} else console.log('\nGitHub Copilot: the program "copilot" was not found. EverTower can’t connect Copilot inside VS Code, only this program in a terminal: brew install --cask copilot-cli')
