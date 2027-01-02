import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { FastifyInstance } from 'fastify'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseAgentFile, readAgentFiles } from '../../src/server/agentFiles.ts'
import { createCollector } from '../../src/server/collector.ts'
import type { Config } from '../../src/server/config.ts'
import { buildServer } from '../../src/server/http.ts'
import { createOutbox } from '../../src/server/outbox.ts'
import { folderProblem } from '../../src/server/places.ts'
import { roleFolders } from '../../src/server/roleFolders.ts'
import { createRolesInUse } from '../../src/server/rolesInUse.ts'
import type { OpenSession } from '../../src/server/rolesInUse.ts'
import { openStore } from '../../src/server/store.ts'
import type { Store } from '../../src/server/store.ts'
import { DEFAULT_ROLES, includedNameOf } from '../../src/shared/roles.ts'
import type { Role, TowerState } from '../../src/shared/types.ts'
import { testConfig } from '../config.ts'

const REPO = resolve(import.meta.dirname, '../..')
let root: string, config: Config, store: Store, app: FastifyInstance
const own = () => join(root, 'own')
const agents = () => join(root, '.claude/agents')
const link = () => { symlinkSync(join(REPO, 'roles'), join(agents(), 'ever-tower')); symlinkSync(own(), join(agents(), 'ever-tower-own')) }
const file = (name: string, text = 'Do it.') => `---\nname: ${name}\ndescription: About ${name}\ntools: Read\n---\n${text}\n`
const call = (method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string, payload?: object) => app.inject({ method, url, headers: { host: 'localhost:4317' }, ...(payload && { payload }) })
const roles = async () => (await call('GET', '/api/state')).json<TowerState>().roles
const role = async (name: string) => (await roles()).find((r) => r.name === name)
const inUse = () => createRolesInUse({ store, claudeDir: config.claudeDir, folders: roleFolders(config.claudeDir, own()) })
const session = (startedWith: string | null, tool?: 'pi'): OpenSession => ({ startedWith, agent: { sessionId: 'abc', name: 's', project: 'x', path: root, status: 'idle', ...(tool && { tool }) }, ...(tool && { pi: { sessionId: 'abc', cwd: root, name: null, busy: false, takesRoles: true, tools: ['read', 'grep', 'find', 'ls', 'bash'], role: null, guard: { version: 1, rules: { projects: [], own: [] }, safeGuard: true } } as OpenSession['pi'] }) } as OpenSession)

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'own-roles-')))
  mkdirSync(agents(), { recursive: true })
  mkdirSync(own())
  config = { ...testConfig, claudeDir: join(root, '.claude'), dataDir: join(root, 'data'), rolesDir: own() }
  store = openStore(join(root, 'data/tower.db'), config)
  const collector = createCollector({ config, store, listAgents: async () => '[]' })
  const outbox = createOutbox({ store, courier: { deliver: async () => new Map() } as never, states: collector.states, wake: async () => ({ ok: true, name: '' }), onChange: () => {} } as never)
  app = buildServer({ config, store, collector, outbox, settings: { file: join(root, 'settings.json'), restart: null } } as never)
})
afterEach(async () => { await app.close(); store.close() })

describe('roles that come with EverTower', () => {
  it('have instructions and limits that can be told for sure', () => {
    const files = readAgentFiles([join(REPO, 'roles')])
    expect(files.map((f) => f.name)).toEqual(['accessibility auditor', 'code quality auditor', 'coordinator', 'fact checker', 'liaison', 'performance auditor', 'research lead', 'researcher', 'reviewer', 'security auditor', 'shared liaison', 'test auditor', 'tester', 'writer'].map(includedNameOf))
    for (const f of files) {
      expect([f.name, f.unclear, f.tools !== null && f.tools.length > 0]).toEqual([f.name, undefined, true])
      expect(DEFAULT_ROLES.some((r) => includedNameOf(r.name) === f.name)).toBe(true)
    }
    expect(files.filter((f) => f.tools!.some((t) => t === 'Edit' || t === 'Write')).map((f) => f.name)).toEqual(['tower-writer'])
  })
  it('only work in Claude Code once they are linked, but in pi at once', async () => {
    expect(await role('writer')).toMatchObject({ file: join(REPO, 'roles/tower-writer.md'), needsSetup: true, source: 'included' })
    expect(inUse().check('reviewer', session('tower-reviewer'))).toMatchObject({ reason: expect.stringMatching(/can’t use them yet/), ways: [{ steps: [{ command: expect.stringMatching(/npm run setup$/) }] }] })
    expect(inUse().check('reviewer', session(null, 'pi'))).toBeNull()
    link()
    expect(await role('writer')).not.toHaveProperty('needsSetup')
    expect(inUse().check('reviewer', session('tower-reviewer'))).toBeNull()
    expect(inUse().check('reviewer', session(null))!.ways.at(-1)!.steps[0]!.command).toContain('claude --agent tower-reviewer')
  })
  it('say what is in the way when the setup couldn’t link them', async () => {
    mkdirSync(join(root, 'second/roles'), { recursive: true })
    symlinkSync(join(root, 'second/roles'), join(agents(), 'ever-tower'))
    expect((await role('writer'))!.setupProblem).toContain(`leads to another EverTower: ${join(root, 'second/roles')}`)
    expect(inUse().check('writer', session('x'))!.ways[0]!.steps[0]!.text).toMatch(/First solve this/)
    rmSync(join(agents(), 'ever-tower'))
    expect(await role('writer')).not.toHaveProperty('setupProblem')
    rmSync(join(root, '.claude'), { recursive: true })
    expect((await role('writer'))!.setupProblem).toMatch(/There is no folder/)
  })
  it('never take the place of a file the user has', async () => {
    link()
    writeFileSync(join(agents(), 'writer.md'), file('writer'))
    expect((await role('writer'))!.file).toBe(join(agents(), 'writer.md'))
    expect(inUse().check('writer', session('writer'))).toBeNull()
  })
})

describe('own roles', () => {
  const critic = { name: 'Film critic', description: 'Says: "good" or bad', instructions: 'Watch films.\n---\nThen write.', access: 'read' }
  it('are saved as a file that says the same, and never over another one', async () => {
    expect((await call('POST', '/api/roles', critic)).statusCode).toBe(201)
    const path = join(own(), 'film-critic.md')
    expect(parseAgentFile(readFileSync(path, 'utf8'), path)).toMatchObject({ name: 'film-critic', description: critic.description, instructions: critic.instructions, tools: ['Read', 'Grep', 'Glob', 'SendMessage', 'ListAgents', 'send_message', 'mcp__ever-tower__send_message'] })
    expect(await role('Film critic')).toMatchObject({ file: path, needsSetup: true, source: 'own' })
    writeFileSync(join(own(), 'taken.md'), 'mine')
    writeFileSync(join(agents(), 'home.md'), 'mine')
    for (const name of ['taken', 'home', '../evil', 'x/y', 'žaba', 'Plan', 'General purpose', 'tower writer']) expect((await call('POST', '/api/roles', { ...critic, name })).statusCode, name).toBe(409)
    expect(readFileSync(join(own(), 'taken.md'), 'utf8')).toBe('mine')
    expect(readdirSync(own()).toSorted()).toEqual(['film-critic.md', 'taken.md'])
    expect(await role('taken')).toBeUndefined()
  })
  it('can get instructions later, but only while they have none', async () => {
    const { id } = (await call('POST', '/api/roles', { name: 'pilot', description: '' })).json<Role>()
    expect((await role('pilot'))!.file).toBeNull()
    const text = { name: 'pilot', description: 'Flies', instructions: 'Fly.', access: 'all' }
    expect((await call('PATCH', `/api/roles/${id}`, text)).statusCode).toBe(200)
    await call('PATCH', `/api/roles/${id}`, { ...text, instructions: 'Crash.' })
    const path = join(own(), 'pilot.md')
    expect(parseAgentFile(readFileSync(path, 'utf8'), path)).toMatchObject({ instructions: 'Fly.', tools: null })
  })
  it('appear by themselves when a file is put into the folder, but not again after they were deleted', async () => {
    writeFileSync(join(own(), 'film-critic.md'), file('film-critic'))
    const found = await role('film critic')
    expect(found).toMatchObject({ description: 'About film-critic', source: 'own' })
    expect((await call('DELETE', `/api/roles/${encodeURIComponent(found!.id)}`)).statusCode).toBe(204)
    expect(await role('film critic')).toBeUndefined()
    expect(existsSync(join(own(), 'film-critic.md'))).toBe(true)
  })
  it('say whether someone may write to others, also with forbidden tools', () => {
    link()
    const mail = (tools: string) => { writeFileSync(join(own(), 'critic.md'), `---\nname: critic\n${tools}---\nDo it.\n`); return inUse().mailOf({ id: 'c', name: 'C', role: 'critic', repo: 'ever-news', photo: '' }, root) }
    expect(mail('')).toBeNull()
    expect(mail('tools: Read, SendMessage, ListAgents, send_message, mcp__ever-tower__send_message\n')).toBeNull()
    expect(mail('tools: Read, SendMessage, ListAgents\n')).toBe('old')
    expect(mail('tools: Read\n')).toBe('none')
    for (const tool of ['SendMessage', 'send_message', 'mcp__ever-tower__send_message', 'mcp__ever-tower']) expect(mail(`disallowedTools: Bash, ${tool}\n`), tool).toBe('none')
  })
  it('count for nobody while two files have the same name', () => {
    link()
    for (const dir of [own(), agents()]) writeFileSync(join(dir, 'writer.md'), file('writer'))
    expect(inUse().check('writer', session('writer'))!.ways[0]!.steps[0]!.text).toMatch(/another role with this name/)
  })
  it('can be somewhere else, but not where Claude Code looks anyway or where others can write', async () => {
    const other = join(root, 'other')
    mkdirSync(other)
    expect((await call('PUT', '/api/places', { tool: 'roles', dir: agents() })).statusCode).toBe(400)
    expect((await call('PUT', '/api/places', { tool: 'roles', dir: root })).statusCode).toBe(400)
    expect((await call('PUT', '/api/places', { tool: 'roles', dir: other })).json()).toEqual({ restarts: false })
    expect(JSON.parse(readFileSync(join(root, 'settings.json'), 'utf8'))).toEqual({ rolesDir: other })
    writeFileSync(join(other, 'x.md'), '')
    expect(folderProblem('roles', other)).toBeNull()
    chmodSync(join(other, 'x.md'), 0o666)
    expect(folderProblem('roles', other)).toMatch(/other accounts/)
  })
  it('are found in subfolders too, as Claude Code does, and checked there', async () => {
    link()
    const sub = join(own(), 'team/deep')
    mkdirSync(sub, { recursive: true })
    writeFileSync(join(sub, 'pilot.md'), file('pilot'))
    expect(await role('pilot')).toMatchObject({ file: join(sub, 'pilot.md'), source: 'own' })
    expect(folderProblem('roles', own())).toBeNull()
    writeFileSync(join(own(), 'pilot.md'), file('pilot'))
    expect(inUse().check('pilot', session('pilot'))!.ways[0]!.steps[0]!.text).toMatch(/another role with this name/)
    chmodSync(join(sub, 'pilot.md'), 0o666)
    expect(folderProblem('roles', own())).toMatch(/other accounts/)
    chmodSync(join(sub, 'pilot.md'), 0o600)
    chmodSync(sub, 0o777)
    expect(folderProblem('roles', own())).toMatch(/other accounts/)
  })
  it('count for nobody when something in the folder can’t be checked', () => {
    link()
    writeFileSync(join(own(), 'pilot.md'), file('pilot'))
    expect(inUse().check('pilot', session('pilot'))).toBeNull()
    const sub = join(own(), 'team')
    mkdirSync(sub)
    for (const target of [join(sub, 'self'), join(root, 'gone'), agents()]) {
      symlinkSync(target, join(sub, 'self'))
      expect(folderProblem('roles', own())).toMatch(/is a link/)
      expect(inUse().check('pilot', session('pilot'))!.ways[0]!.steps[0]!.text).toMatch(/is a link/)
      rmSync(join(sub, 'self'))
    }
    chmodSync(sub, 0o000)
    expect(folderProblem('roles', own())).toMatch(/can’t open/)
    chmodSync(sub, 0o700)
    expect(folderProblem('roles', own())).toBeNull()
  })
  it('can’t hide behind a role of the same name', () => {
    link()
    for (const name of ['researcher', 'x']) writeFileSync(join(agents(), `${name}.md`), file(name))
    const why = (name: string, agent: string) => inUse().check(name, session(agent))?.ways[0]!.steps[0]!.text ?? null
    expect([why('researcher', 'researcher'), why('writer', 'tower-writer')]).toEqual([null, null])
    writeFileSync(join(own(), 'odd.md'), file('tower-writer'))
    expect(why('writer', 'tower-writer')).toMatch(/another role with this name/)
    rmSync(join(own(), 'odd.md'))
    // Nothing of the user's own is visible here, only that something can't be checked.
    symlinkSync(root, join(own(), 'elsewhere'))
    expect([why('researcher', 'researcher'), why('writer', 'tower-writer')]).toEqual([expect.stringMatching(/is a link/), expect.stringMatching(/is a link/)])
    // A project's own file comes first in Claude Code, so nothing can take its place.
    mkdirSync(join(root, 'project/.claude/agents'), { recursive: true })
    writeFileSync(join(root, 'project/.claude/agents/researcher.md'), file('researcher'))
    const there = session('researcher')
    expect(inUse().check('researcher', { ...there, agent: { ...there.agent, path: join(root, 'project') } })).toBeNull()
  })
  describe('of two files with the same name, neither counts', () => {
    const why = (name: string, agent = name) => inUse().check(name, session(agent))?.ways[0]!.steps[0]!.text ?? null
    const twice = expect.stringMatching(/another role with this name/)
    const put = (path: string, name: string) => { mkdirSync(join(path, '..'), { recursive: true }); writeFileSync(path, file(name)) }
    beforeEach(() => { link(); put(join(agents(), 'pilot.md'), 'pilot'); expect(why('pilot')).toBeNull() })
    it('also when only upper and lower case differ', () => {
      put(join(own(), 'p.md'), 'Pilot')
      expect(why('pilot')).toEqual(twice)
    })
    it('also in one folder', () => {
      put(join(agents(), 'pilot2.md'), 'pilot')
      expect(why('pilot')).toEqual(twice)
    })
    it('also in a subfolder of the personal folder, or behind the user’s own link', () => {
      put(join(agents(), 'team/p.md'), 'pilot')
      expect(why('pilot')).toEqual(twice)
      rmSync(join(agents(), 'team'), { recursive: true })
      put(join(root, 'dotfiles/p.md'), 'pilot')
      symlinkSync(join(root, 'dotfiles'), join(agents(), 'mine'))
      symlinkSync(join(agents(), 'mine'), join(root, 'dotfiles/round'))
      expect(why('pilot')).toEqual(twice)
    })
    it('also between a personal and an included one', () => {
      put(join(agents(), 'w.md'), 'tower-writer')
      expect(why('writer', 'tower-writer')).toEqual(twice)
    })
    it('also in one project', () => {
      for (const name of ['a', 'b']) put(join(root, `project/.claude/agents/${name}.md`), 'pilot')
      const there = session('pilot')
      expect(inUse().check('pilot', { ...there, agent: { ...there.agent, path: join(root, 'project') } })).not.toBeNull()
    })
    it('also when the link still leads to an earlier folder, whose roles aren’t offered any more', () => {
      put(join(root, 'earlier/p.md'), 'pilot')
      put(join(root, 'earlier/gone.md'), 'gone')
      rmSync(join(agents(), 'ever-tower-own'))
      symlinkSync(join(root, 'earlier'), join(agents(), 'ever-tower-own'))
      expect(why('pilot')).toEqual(twice)
      expect(inUse().check('gone', session('gone'))!.reason).toMatch(/instructions/)
      put(join(own(), 'gone.md'), 'gone')
      expect(inUse().check('gone', session('gone'))!.reason).toMatch(/can’t use them yet/)
    })
    it('also when a project’s differs only in upper and lower case, or something in the project can’t be seen', () => {
      const project = join(root, 'project')
      const there = { ...session('pilot'), agent: { ...session('pilot').agent, path: project } }
      put(join(project, '.claude/agents/p.md'), 'pilot')
      expect(inUse().check('pilot', there)).toBeNull()
      put(join(project, '.claude/agents/p.md'), 'Pilot')
      expect(inUse().check('pilot', there)!.ways[0]!.steps[0]!.text).toMatch(/only in upper and lower case/)
      rmSync(join(project, '.claude/agents/p.md'))
      expect(inUse().check('pilot', there)).toBeNull()
      for (let i = 0; i < 1001; i++) mkdirSync(join(project, `.claude/agents/d${i}`))
      expect(inUse().check('pilot', there)!.ways[0]!.steps[0]!.text).toMatch(/too many folders/)
    })
    it('but the same file found in two ways is one', () => {
      symlinkSync(join(agents(), 'pilot.md'), join(agents(), 'again.md'))
      expect(why('pilot')).toBeNull()
    })
  })
  it('need no link where Claude Code looks anyway', () => {
    const inside = join(agents(), 'mine')
    mkdirSync(inside)
    writeFileSync(join(inside, 'pilot.md'), file('pilot'))
    const roles = createRolesInUse({ store, claudeDir: config.claudeDir, folders: roleFolders(config.claudeDir, inside) })
    expect(roles.check('pilot', session('pilot'))).toBeNull()
  })
  it('are not looked for in a folder with far too much in it', () => {
    for (let i = 0; i < 1001; i++) mkdirSync(join(own(), `d${i}`))
    expect(folderProblem('roles', own())).toMatch(/too many folders/)
  })
})
