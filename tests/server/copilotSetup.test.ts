import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'

const REPO = resolve(import.meta.dirname, '../..')
let root: string
const program = (name: string, text: string) => {
  writeFileSync(join(root, 'bin', name), `#!/bin/sh\necho "${name} $*" >> "${root}/calls"\n${text}\n`)
  chmodSync(join(root, 'bin', name), 0o755)
}
/** Only stand-ins are reachable, never the real Copilot or Homebrew. */
const run = () => spawnSync(process.execPath, [join(REPO, 'scripts/setup-copilot.ts')], { encoding: 'utf8', env: { HOME: root, PATH: `${join(root, 'bin')}:/bin:/usr/bin` } })
const calls = () => (existsSync(join(root, 'calls')) ? readFileSync(join(root, 'calls'), 'utf8').trim().split('\n') : [])
const copilot = (version: string) => { writeFileSync(join(root, 'version'), version); program('copilot', `[ "$1" = --version ] && echo "GitHub Copilot CLI $(cat "${root}/version")."; exit 0`) }
const addOn = () => join(root, '.copilot/extensions/ever-tower/extension.mjs')

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'copilot-setup-'))
  mkdirSync(join(root, 'bin'))
})

describe('npm run setup:copilot', () => {
  it('copies the add-on and switches add-ons on, also when it runs again', () => {
    copilot('1.0.129')
    expect(run().status).toBe(0)
    const { status, stdout } = run()
    expect(status).toBe(0)
    expect(stdout).toContain('always allow')
    expect(readFileSync(addOn(), 'utf8')).toBe(readFileSync(join(REPO, 'copilot/ever-tower/extension.mjs'), 'utf8'))
    expect(calls()).toContain('copilot config experimental true')
    expect(calls().join()).not.toContain('brew')
  })
  it('updates an old Copilot first', () => {
    copilot('0.0.394')
    program('brew', `[ "$1" = upgrade ] && echo 1.1.0 > "${root}/version"; exit 0`)
    expect(run().status).toBe(0)
    expect(calls()).toContain('brew upgrade --cask copilot-cli')
    expect(existsSync(addOn())).toBe(true)
  })
  it('lets Copilot update itself without Homebrew', () => {
    copilot('0.9.500')
    program('brew', 'exit 1')
    const { status, stderr } = run()
    expect(calls()).toContain('copilot update')
    expect(status).toBe(1)
    expect(stderr).toContain('Nothing else was changed')
    expect(existsSync(addOn())).toBe(false)
  })
  it('says how to install Copilot when it is missing', () => {
    const { status, stderr } = run()
    expect(status).toBe(1)
    expect(stderr).toContain('brew install --cask copilot-cli')
  })
})
