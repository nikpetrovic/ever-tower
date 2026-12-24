import { mkdtempSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadConfig, repoForPath } from '../../src/server/config.ts'

const people = [
  { id: 'aw', repo: 'ever-admin', role: 'worker', name: 'A', photo: '/a.jpg' },
  { id: 'al', repo: 'ever-admin', role: 'liaison', name: 'B', photo: '/b.jpg' },
]
const valid = {
  port: 4317, claudeDir: '~/.claude', dataDir: 'data', people,
  repos: [{ name: 'ever-admin', path: '../ever-admin', liaisonAgent: 'ever-admin-liaison' }],
}
function configFile(content: unknown): string {
  const dir = mkdtempSync(join(tmpdir(), 'tower-'))
  const file = join(dir, 'config.json')
  writeFileSync(file, JSON.stringify(content))
  return file
}

describe('config', () => {
  it('resolves relative paths and the home folder', () => {
    const file = configFile(valid)
    const c = loadConfig(file)
    expect(c.claudeDir).toBe(join(homedir(), '.claude'))
    expect(c.dataDir).toBe(join(file, '../data'))
    expect(c.repos[0]!.path).toBe(join(file, '../../ever-admin'))
  })
  it('says what is missing', () => {
    expect(() => loadConfig(configFile({ ...valid, repos: undefined }))).toThrow(/repos/)
  })
  it('refuses a person from an unknown repo', () => {
    expect(() => loadConfig(configFile({ ...valid, people: [{ ...people[0], repo: 'other' }] }))).toThrow(/other/)
  })
  it('needs a worker and a liaison for every repo', () => {
    expect(() => loadConfig(configFile({ ...valid, people: [people[0]] }))).toThrow(/ever-admin.*liaison/)
  })
  it('maps folders to repos without mixing up similar names', () => {
    const c = { ...loadConfig(configFile(valid)), repos: [{ name: 'ever-admin', path: '/x/ever-admin', liaisonAgent: 'l' }] }
    expect(repoForPath(c, '/x/ever-admin')?.name).toBe('ever-admin')
    expect(repoForPath(c, '/x/ever-admin/.claude/worktrees/spec-1')?.name).toBe('ever-admin')
    expect(repoForPath(c, '/x/ever-admin-ui')).toBeNull()
  })
})
