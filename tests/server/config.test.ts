import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { defaults, loadConfig, repoForPath } from '../../src/server/config.ts'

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
    expect(() => loadConfig(configFile({ ...valid, port: undefined }))).toThrow(/port/)
    expect(() => loadConfig('/nowhere/config.json')).toThrow(/ENOENT/)
  })
  it('starts empty without a settings file, which only needs what differs', () => {
    const c = loadConfig('/nowhere/config.json', defaults({}))
    expect(c).toMatchObject({ port: 4317, dataDir: '/nowhere/data', repos: [], people: [], pi: { people: [] } })
    expect(loadConfig(configFile({ port: 4400 }), defaults({}))).toMatchObject({ port: 4400, claudeDir: c.claudeDir, people: [] })
  })
  it('keeps the user’s own projects and people out of the repo', () => {
    const root = join(import.meta.dirname, '../..')
    expect(execFileSync('git', ['ls-files', 'ever-tower.config.json'], { cwd: root, encoding: 'utf8' })).toBe('')
    expect(execFileSync('git', ['check-ignore', 'ever-tower.config.json'], { cwd: root, encoding: 'utf8' })).toContain('ever-tower.config.json')
  })
  it('refuses a person from an unknown repo', () => {
    expect(() => loadConfig(configFile({ ...valid, people: [{ ...people[0], repo: 'other' }] }))).toThrow(/other/)
  })
  it('needs at least one person for every repo, in any role', () => {
    expect(() => loadConfig(configFile({ ...valid, people: [] }))).toThrow(/ever-admin/)
    const alone = { ...valid, repos: [{ name: 'book', path: '../book' }], people: [{ id: 'w', repo: 'book', role: 'writer', name: 'W', photo: '/w.jpg' }] }
    expect(loadConfig(configFile(alone)).people[0]!.role).toBe('writer')
  })
  it('refuses two people it could not tell apart', () => {
    const second = { ...people[0]!, id: 'aw2', name: 'C' }
    expect(() => loadConfig(configFile({ ...valid, people: [...people, second] }))).toThrow(/A and C/)
    expect(loadConfig(configFile({ ...valid, people: [...people, { ...second, agent: 'reviewer' }] })).people).toHaveLength(3)
  })
  it('knows people who work in pi, without a repo of their own', () => {
    const max = { id: 'max', repo: 'eversoft', role: 'worker', name: 'M', photo: '/m.jpg' }
    const pi = { dir: '~/.pi', linkDir: '~/.ever-tower/pi', people: [{ path: '..', person: 'max' }] }
    const file = configFile({ ...valid, people: [...people, max], pi })
    const c = loadConfig(file)
    expect(c.pi).toEqual({ dir: join(homedir(), '.pi'), linkDir: join(homedir(), '.ever-tower/pi'), people: [{ path: join(file, '../..'), person: 'max' }] })
    expect(c.people.map((p) => p.tool)).toEqual([undefined, undefined, 'pi'])
    expect(() => loadConfig(configFile({ ...valid, pi }))).toThrow(/max/)
  })
  it('maps folders to repos without mixing up similar names', () => {
    const c = { ...loadConfig(configFile(valid)), repos: [{ name: 'ever-admin', path: '/x/ever-admin', liaisonAgent: 'l' }] }
    expect(repoForPath(c, '/x/ever-admin')?.name).toBe('ever-admin')
    expect(repoForPath(c, '/x/ever-admin/.claude/worktrees/spec-1')?.name).toBe('ever-admin')
    expect(repoForPath(c, '/x/ever-admin-ui')).toBeNull()
    const nested = { ...c, repos: [{ name: 'x', path: '/x', exact: true as const }, ...c.repos] }
    expect(['/x', '/x/ever-admin/docs', '/x/other', '/x/.claude/worktrees/a'].map((p) => repoForPath(nested, p)?.name)).toEqual(['x', 'ever-admin', undefined, 'x'])
  })
})
