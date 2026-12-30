import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { needsBuild } from '../../scripts/serve.ts'
import { createCollector } from '../../src/server/collector.ts'
import { loadConfig } from '../../src/server/config.ts'
import type { Config } from '../../src/server/config.ts'
import { buildServer } from '../../src/server/http.ts'
import { createOutbox } from '../../src/server/outbox.ts'
import { piSessionsDir } from '../../src/server/pi.ts'
import { addOnOf, createPlaces, folderProblem, listFolders, saveFolder, toFolder, toolsIn, useFolders } from '../../src/server/places.ts'
import { openStore } from '../../src/server/store.ts'

let root: string
let config: Config
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'places-'))
  config = { port: 1, claudeDir: join(root, '.claude'), dataDir: join(root, 'data'), repos: [], people: [], pi: { dir: join(root, '.pi'), linkDir: join(root, 'l'), people: [] }, copilot: { dir: join(root, '.copilot'), linkDir: join(root, 'c') } }
})
const missing = () => Promise.reject(Object.assign(new Error('spawn claude ENOENT'), { code: 'ENOENT' }))
const session = { sessionId: 'p1', cwd: '/x/shop', name: 'Shop', busy: false, takesRoles: true, tools: [], role: null }

describe('looking for agents', () => {
  it('finds those in pi and Copilot when Claude Code is missing', async () => {
    const c = createCollector({ config, store: openStore(':memory:', config), listAgents: missing, listPi: async () => [session], listCopilot: async () => [{ ...session, sessionId: 'c1' }] })
    c.tick()
    await c.refreshStates()
    expect(c.running().map((r) => r.tool)).toEqual(['pi', 'copilot'])
    expect(c.warnings()).toEqual([])
    expect([c.claude(), c.isReached('pi')]).toEqual(['noProgram', true])
  })
  it('keeps what it knew of a tool that doesn’t answer, and says so', async () => {
    const listPi = vi.fn(async () => [session])
    const c = createCollector({ config, store: openStore(':memory:', config), listAgents: async () => '[]', listPi })
    await c.refreshStates()
    listPi.mockRejectedValue(new Error('broken'))
    await c.refreshStates()
    expect(c.running()).toHaveLength(1)
    expect(c.warnings()).toEqual(["Can't read the agents' status in pi: broken"])
    expect(c.claude()).toBe('ready')
  })
})

describe('the places', () => {
  const places = (programs = '', isReached = false) => createPlaces({ config, claude: () => 'ready', isReached: () => isReached, programs: async () => programs })
  const install = (tool: 'pi' | 'copilot') => {
    const { from, to } = addOnOf(tool, config[tool]!.dir)
    mkdirSync(dirname(to), { recursive: true })
    copyFileSync(from, to)
    return to
  }
  it('say what is missing', () => {
    const states = () => places().list().map((p) => p.state)
    expect(states()).toEqual(['ready', 'missing', 'missing'])
    mkdirSync(join(root, '.pi/agent'), { recursive: true })
    mkdirSync(join(root, '.copilot'))
    expect(states()).toEqual(['ready', 'noAddOn', 'noAddOn'])
    install('copilot')
    writeFileSync(install('pi'), 'old')
    expect(states()).toEqual(['ready', 'oldAddOn', 'ready'])
  })
  it('say when a tool runs but can’t be seen, and tell the page only about changes', async () => {
    const p = places('/usr/local/bin/pi --model x\n/bin/zsh')
    const heard = vi.fn()
    p.subscribe(heard)
    await p.look()
    await p.look()
    expect(heard).toHaveBeenCalledTimes(1)
    expect(p.list().map((x) => x.unreached)).toEqual([undefined, true, undefined])
    const reached = places('pi', true)
    await reached.look()
    expect(reached.list()[1]!.unreached).toBeUndefined()
  })
  it('recognise programs by name only', () => {
    expect([...toolsIn('pi\nnode /opt/bin/copilot --x\nvim pi\n/a/copilot-runtime --y\n/opt/homebrew/bin/copilot')]).toEqual(['pi', 'copilot'])
  })
})

describe('choosing a folder', () => {
  it('needs one that belongs to the tool', () => {
    expect(folderProblem('pi', join(root, 'x'))).toMatch(/There is no folder/)
    expect(folderProblem('pi', root)).toMatch(/doesn’t look like the folder of pi/)
    mkdirSync(join(root, 'own/sessions'), { recursive: true })
    expect(folderProblem('pi', join(root, 'own'))).toBeNull()
    expect(piSessionsDir(join(root, 'own'))).toBe(join(root, 'own/sessions'))
    expect(piSessionsDir('/x/.pi')).toBe('/x/.pi/agent/sessions')
    expect(toFolder(' ~/a ')).toBe(join(homedir(), 'a'))
  })
  it('refuses one that someone else could change, because programs in it run as the user', () => {
    const dir = join(root, 'claude')
    mkdirSync(join(dir, 'agents'), { recursive: true })
    writeFileSync(join(dir, 'settings.json'), '{}')
    expect(folderProblem('claude', dir)).toBeNull()
    expect(folderProblem('claude', dir, process.getuid!() + 1)).toMatch(/other accounts/)
    for (const [path, open, usual] of [[dir, 0o777, 0o755], [join(dir, 'settings.json'), 0o666, 0o644], [join(dir, 'agents'), 0o777, 0o755], [root, 0o777, 0o700]] as const) {
      chmodSync(path, open)
      expect(folderProblem('claude', dir), path).toMatch(/other accounts/)
      chmodSync(path, usual)
    }
    expect(folderProblem('claude', dir)).toBeNull()
    symlinkSync(dir, join(root, 'link'))
    expect(toFolder(join(root, 'link'))).toBe(realpathSync(dir))
  })
  it('lists folders only, those of the tool first and hidden ones last', () => {
    for (const dir of ['b', '.hidden', 'a', 'other/agent/sessions/--x--', '.codex/sessions/2026']) mkdirSync(join(root, dir), { recursive: true })
    writeFileSync(join(root, 'secret.txt'), '')
    const { dir, folders, problem } = listFolders('pi', join(root, 'gone/deeper'))
    expect(dir).toBe(root)
    expect(folders.map((f) => f.name)).toEqual(['other', 'a', 'b', '.codex', '.hidden'])
    expect(folders.filter((f) => f.fits)).toHaveLength(1)
    expect(problem).toMatch(/doesn’t look like the folder of pi/)
    expect(listFolders('pi', join(root, 'other')).problem).toBeNull()
    for (const dir of ['c1/projects/-x-shop', 'c2/projects/shop', 'c3/session-state']) mkdirSync(join(root, dir), { recursive: true })
    const marked = (tool: 'claude' | 'copilot') => listFolders(tool, root).folders.filter((f) => f.fits).map((f) => f.name)
    expect([marked('claude'), marked('copilot')]).toEqual([['c1'], ['c3']])
    chmodSync(join(root, 'a'), 0)
    expect(() => listFolders('pi', join(root, 'a'))).toThrow(/EACCES/)
    chmodSync(join(root, 'a'), 0o700)
  })
  it('changes only that in the settings file', () => {
    const file = join(root, 'settings.json')
    saveFolder(file, 'claude', '/c')
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ claudeDir: '/c' })
    writeFileSync(file, JSON.stringify({ port: 4400, dataDir: 'd', claudeDir: '/c', pi: { dir: '/a', linkDir: '/l', people: [] } }))
    saveFolder(file, 'pi', '/b')
    saveFolder(file, 'copilot', '/d')
    expect(loadConfig(file)).toMatchObject({ port: 4400, claudeDir: '/c', pi: { dir: '/b', linkDir: '/l' }, copilot: { dir: '/d' } })
  })
  it('is used by the programs EverTower starts', () => {
    const env = { CLAUDE_CONFIG_DIR: '/old' }
    useFolders({ ...config, claudeDir: join(homedir(), '.claude') }, env)
    expect(env).toEqual({ PI_CODING_AGENT_DIR: join(root, '.pi/agent') })
    useFolders(config, env)
    expect(env.CLAUDE_CONFIG_DIR).toBe(join(root, '.claude'))
  })
  it('works from the page, which then says whether EverTower restarts', async () => {
    const store = openStore(':memory:', config)
    const collector = createCollector({ config, store, listAgents: async () => '[]' })
    const outbox = createOutbox({ store, courier: vi.fn(), states: collector.states, onChange: () => {} })
    const restart = vi.fn()
    const file = join(root, 'settings.json')
    const app = buildServer({ config, store, collector, outbox, settings: { file, restart } })
    const put = (dir: string) => app.inject({ method: 'PUT', url: '/api/places', headers: { host: 'localhost:1' }, payload: { tool: 'copilot', dir } })
    expect((await put(join(root, 'x'))).statusCode).toBe(400)
    expect((await app.inject({ url: `/api/folders?tool=pi&dir=${root}`, headers: { host: 'localhost:1' } })).json()).toMatchObject({ dir: realpathSync(root) })
    expect((await app.inject({ url: `/api/folders?tool=pi&dir=${root}`, headers: { host: 'evil.example' } })).statusCode).toBe(403)
    expect(restart).not.toHaveBeenCalled()
    mkdirSync(join(root, 'cop/session-state'), { recursive: true })
    expect((await put(join(root, 'cop'))).json()).toEqual({ restarts: true })
    await vi.waitFor(() => expect(restart).toHaveBeenCalledTimes(1))
    expect(readFileSync(file, 'utf8')).toContain(realpathSync(join(root, 'cop')))
    await app.close()
  })
})

it('builds the page when it is missing or older than the code', () => {
  const [page, code] = [join(root, 'index.html'), join(root, 'code')]
  mkdirSync(code)
  writeFileSync(join(code, 'a.ts'), '')
  expect(needsBuild(page, [code])).toBe(true)
  writeFileSync(page, '')
  utimesSync(page, new Date(Date.now() + 5000), new Date(Date.now() + 5000))
  expect(needsBuild(page, [code])).toBe(false)
  utimesSync(join(code, 'a.ts'), new Date(Date.now() + 9000), new Date(Date.now() + 9000))
  expect(needsBuild(page, [code])).toBe(true)
})
