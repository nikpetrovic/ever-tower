import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_ROLES } from '../../src/shared/roles.ts'

const REPO = resolve(import.meta.dirname, '../..')
const AGENTS = join(REPO, '.claude/agents')
const ROLES = join(REPO, 'roles')
const auditors = DEFAULT_ROLES.filter((r) => r.name.endsWith('auditor'))

describe('the instructions of the auditors', () => {
  it('exist for every auditor role', () => {
    expect(readdirSync(AGENTS).sort()).toEqual(auditors.map((r) => `${r.id}.md`).sort())
  })
  it.each(auditors.map((r) => r.id))('%s has its own name, and no tools for editing', (id) => {
    for (const [dir, name] of [[AGENTS, id], [ROLES, `tower-${id}`]] as const) {
      const text = readFileSync(join(dir, `${name}.md`), 'utf8')
      expect(text).toMatch(new RegExp(`^---\nname: ${name}\n`))
      expect(/^tools: (.*)$/m.exec(text)![1]).toBe('Read, Grep, Glob, Bash, SendMessage, ListAgents, send_message, mcp__ever-tower__send_message')
    }
    // The short version is only for a session in ever-tower.
    expect(readFileSync(join(AGENTS, `${id}.md`), 'utf8')).toContain(`Read \`roles/tower-${id}.md\``)
  })
  it('have the same rules at the end, and no word about a folder that other projects don’t have', () => {
    const texts = auditors.map(({ id }) => readFileSync(join(ROLES, `tower-${id}.md`), 'utf8'))
    const rules = texts.map((t) => t.split('## Rules for every audit')[1])
    expect(rules[0]).toContain('Never change the project')
    expect(new Set(rules).size).toBe(1)
    for (const t of texts) expect(t).not.toMatch(/docs\/guides|data\/audits/)
  })
})

describe('npm run audit', () => {
  let root: string
  /** Runs a copy of the script beside invented projects, with a stand-in for Claude Code that prints what it gets. */
  const run = (...args: string[]) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [join(root, 'ever-tower/scripts/audit.ts'), ...args], { encoding: 'utf8', env: { ...process.env, PATH: `${join(root, 'bin')}:${process.env.PATH}` } })
    return { status, stderr, lines: stdout.trimEnd().split('\n') }
  }
  beforeAll(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'audit-')))
    for (const dir of ['bin', 'book', 'ever-tower/scripts', 'ever-tower/.claude/agents']) mkdirSync(join(root, dir), { recursive: true })
    writeFileSync(join(root, 'ever-tower/scripts/audit.ts'), readFileSync(join(REPO, 'scripts/audit.ts')))
    for (const { id } of auditors) writeFileSync(join(root, `ever-tower/.claude/agents/${id}.md`), '')
    writeFileSync(join(root, 'bin/claude'), '#!/bin/sh\npwd\nfor a in "$@"; do echo "$a"; done\nexit 3\n')
    chmodSync(join(root, 'bin/claude'), 0o755)
  })

  it('starts the auditor in ever-tower, with access to the named project only', () => {
    const { status, lines } = run('security', 'book')
    expect(lines).toEqual([join(root, 'ever-tower'), '--add-dir', join(root, 'book'), '--agent', 'security-auditor', '--name', 'security auditor book', `Audit the project book in ${join(root, 'book')}`])
    expect(status).toBe(3)
  })
  it('knows types of several words', () => {
    expect(run('code-quality', 'book').lines).toContain('code-quality-auditor')
  })
  it.each([[[]], [['security']], [['magic', 'book']], [['security', 'none']], [['security', '..']], [['security', '../book']]])('explains itself for %j', (args) => {
    const { status, stderr } = run(...args)
    expect(status).toBe(1)
    expect(stderr).toMatch(/npm run audit <type> <project>[\s\S]*accessibility, code-quality, performance, security, test/)
  })
})
