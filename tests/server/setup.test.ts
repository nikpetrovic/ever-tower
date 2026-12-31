import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'

const REPO = resolve(import.meta.dirname, '../..')
let root: string
const at = (path: string) => join(root, path)
const write = (path: string, text: string) => { mkdirSync(join(at(path), '..'), { recursive: true }); writeFileSync(at(path), text) }
/** With a home folder of its own, and without any real program. The settings of the user's EverTower are never read: this copy has none. */
const run = () => spawnSync(process.execPath, [join(REPO, 'scripts/setup.ts')], { encoding: 'utf8', env: { HOME: root, PATH: `${at('bin')}:/bin:/usr/bin` } })

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'setup-')))
  mkdirSync(at('bin'))
  write('.claude/settings.json', '{"mine":true}')
  write('.claude/agents/researcher.md', 'my own researcher')
  write('.pi/agent/settings.json', '{}')
})

describe.skipIf(existsSync(join(REPO, 'ever-tower.config.json')))('npm run setup', () => {
  it('links both folders, and changes nothing when it runs again', () => {
    expect(run().stdout).toMatch(/Roles that come with EverTower: added[\s\S]*Your own roles: added[\s\S]*Add-on: added/)
    expect(readFileSync(at('.claude/agents/ever-tower/tower-writer.md'), 'utf8')).toContain('name: tower-writer')
    expect(readlinkSync(at('.claude/agents/ever-tower-own'))).toBe(at('.ever-tower/roles'))
    write('.ever-tower/roles/mine.md', 'mine')
    const { status, stdout } = run()
    expect(status).toBe(0)
    expect(stdout.match(/nothing changed/g)).toHaveLength(3)
    expect([readFileSync(at('.claude/agents/researcher.md'), 'utf8'), readFileSync(at('.claude/settings.json'), 'utf8'), readFileSync(at('.ever-tower/roles/mine.md'), 'utf8')]).toEqual(['my own researcher', '{"mine":true}', 'mine'])
    expect(readdirSync(at('.claude/agents')).toSorted()).toEqual(['ever-tower', 'ever-tower-own', 'researcher.md'])
  })
  it('leaves alone what is already in the place of a link', () => {
    write('.claude/agents/ever-tower/x.md', 'x')
    mkdirSync(at('other/roles'), { recursive: true })
    const { status, stdout } = run()
    expect(status).toBe(1)
    expect(stdout).toContain('is already something else')
    expect(readFileSync(at('.claude/agents/ever-tower/x.md'), 'utf8')).toBe('x')
    rmSync(at('.claude/agents/ever-tower'), { recursive: true })
    symlinkSync(at('other/roles'), at('.claude/agents/ever-tower'))
    expect(run().stdout).toContain(`leads to another EverTower: ${at('other/roles')}`)
    expect(readlinkSync(at('.claude/agents/ever-tower'))).toBe(at('other/roles'))
    // EverTower was moved, so the link leads nowhere.
    rmSync(at('other'), { recursive: true })
    expect(run().stdout).toContain(`Before, it led to ${at('other/roles')}`)
    expect(existsSync(at('.claude/agents/ever-tower/tower-writer.md'))).toBe(true)
  })
  it('adds one MCP server to Claude Code, once, and leaves someone else’s alone', () => {
    const say = (get: string) => { write('bin/claude', `#!/bin/sh\necho "$*" >> "${at('calls')}"\n[ "$2" = get ] && { ${get}; }\nexit 0\n`); chmodSync(at('bin/claude'), 0o755) }
    const calls = () => readFileSync(at('calls'), 'utf8').trim().split('\n').filter((c) => /^mcp (add|remove)/.test(c))
    say('exit 1')
    const first = run()
    expect(first.stdout).toMatch(/Messages to agents in other tools: added[\s\S]*To undo it/)
    expect(calls()).toEqual([`mcp add --scope user ever-tower -- ${process.execPath} ${join(REPO, 'claude/server.mjs')}`])
    say(`echo "Command: ${process.execPath} ${join(REPO, 'claude/server.mjs')}"; exit 0`)
    expect(run().stdout).toContain('Messages to agents in other tools: already there')
    say('echo "Command: npx something-else"; exit 0')
    expect(run()).toMatchObject({ status: 1, stdout: expect.stringContaining('another MCP server called "ever-tower"') })
    expect(calls()).toHaveLength(1)
    say('echo "Command: node /old/ever-tower/claude/server.mjs"; exit 0')
    expect(run().stdout).toContain('Messages to agents in other tools: updated')
    expect(calls().slice(1).map((c) => c.split(' ')[1])).toEqual(['remove', 'add'])
  })
  it('updates an old add-on, and says what isn’t there', () => {
    write('.pi/agent/extensions/ever-tower.ts', 'old')
    rmSync(at('.claude'), { recursive: true })
    const { stdout } = run()
    expect(stdout).toMatch(/Add-on: updated/)
    expect(stdout).toMatch(/Claude Code:\n- not set up/)
    expect(stdout).toMatch(/“?"copilot" was not found/)
    expect(lstatSync(at('.claude'), { throwIfNoEntry: false })).toBeUndefined()
  })
  it('doesn’t touch Copilot’s settings again once the add-on is there', () => {
    writeFileSync(at('bin/copilot'), `#!/bin/sh\necho "$*" >> "${at('calls')}"\necho 1.0.129\n`)
    chmodSync(at('bin/copilot'), 0o755)
    write('.copilot/settings.json', '{}')
    run()
    expect(readFileSync(at('calls'), 'utf8')).toContain('config experimental true')
    expect(readFileSync(at('.copilot/agents/ever-tower/tower-writer.md'), 'utf8')).toContain('name: tower-writer')
    expect(readlinkSync(at('.copilot/agents/ever-tower-own'))).toBe(at('.ever-tower/roles'))
    write('.copilot/agents/mine.md', 'mine')
    writeFileSync(at('calls'), '')
    expect(run().stdout).toContain('npm run setup:copilot')
    expect(readFileSync(at('calls'), 'utf8')).toBe('--version\n')
    expect(readFileSync(at('.copilot/agents/mine.md'), 'utf8')).toBe('mine')
  })
})
