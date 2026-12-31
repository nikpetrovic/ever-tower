import { randomUUID } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createCollector } from '../../src/server/collector.ts'
import { defaults, loadConfig } from '../../src/server/config.ts'
import type { Config } from '../../src/server/config.ts'
import { copilotFile, parseCopilotLines } from '../../src/server/copilot.ts'
import { buildServer } from '../../src/server/http.ts'
import { createOutbox } from '../../src/server/outbox.ts'
import { createPiLink } from '../../src/server/piLink.ts'
import type { AddOnSession, PiSession } from '../../src/server/piLink.ts'
import { openStore } from '../../src/server/store.ts'
import type { Store } from '../../src/server/store.ts'
import { piConfig } from '../config.ts'
import * as cp from '../copilotFixtures.ts'
import * as fx from '../fixtures.ts'
import * as pi from '../piFixtures.ts'
import type { TowerState } from '../../src/shared/types.ts'

vi.mock('@github/copilot-sdk/extension', () => ({ joinSession: async () => (globalThis as { copilot?: unknown }).copilot }))

const at = (minute: number) => new Date(Date.now() + minute * 60_000).toISOString()

describe('Copilot’s session files', () => {
  const parse = (...lines: string[]) => parseCopilotLines(lines, 'c1', 'marina')
  it('give the folder, the user’s messages and the last text of a turn', () => {
    const { events, problems } = parse(cp.start('c1', '/x/ever-news'), cp.prompt('Hi', { clientTurnId: 'a:marina' }), cp.answer('', { data: { toolRequests: [{}], phase: undefined } }), cp.answer('I look first.', { data: { phase: 'commentary' } }), cp.answer('Done.'))
    expect(problems).toBe(0)
    expect(events).toMatchObject([{ type: 'session', cwd: '/x/ever-news' }, { type: 'copilotPrompt', text: 'Hi', outgoingId: 'a:marina', personId: 'marina' }, { type: 'closing', text: 'Done.' }])
  })
  it('know the last text also from models that don’t mark it', () => {
    const plain = { phase: undefined }
    expect(parse(cp.answer('Done.', { data: plain }), cp.answer('I look first.', { data: { ...plain, toolRequests: [{}] } }), cp.answer('Part', { data: { ...plain, chunkCount: 3 } })).events).toMatchObject([{ text: 'Done.' }])
  })
  it('leave out helper agents, and what Copilot writes to its agent', () => {
    expect(parse(cp.prompt('Look', { agentId: 'h', source: 'agent-c1' }), cp.answer('Found.', { agentId: 'h' }), cp.answer('Found.', { data: { parentToolCallId: 't' } }), cp.prompt('Command ended', { source: 'system' }))).toEqual({ events: [], problems: 0 })
  })
  it('count damaged lines, and skip events nobody needs', () => {
    expect(parse('{', '5', '', cp.event('session.start', {}), cp.event('user.message', { content: 5 }), cp.event('tool.execution_start', {}), cp.answer('x', { at: 'never' }))).toEqual({ events: [], problems: 5 })
  })
})

describe('the add-on for Copilot', () => {
  let dir: string, handlers: Record<string, (e: { data: object }) => void>, active: boolean, pending: object[], title: string | null
  const send = vi.fn(async (_message: object) => 'x')
  beforeEach(async () => {
    dir = join(mkdtempSync(join(tmpdir(), 'cp-')), 'link')
    process.env.EVER_TOWER_COPILOT_DIR = dir
    handlers = {}
    active = false
    pending = []
    title = 'Logo'
    send.mockClear()
    ;(globalThis as { copilot?: unknown }).copilot = {
      sessionId: 'c1', send, log: vi.fn(), on: (type: string, fn: (e: { data: object }) => void) => { handlers[type] = fn },
      rpc: { metadata: { activity: async () => ({ hasActiveWork: active }), snapshot: async () => ({ workingDirectory: '/x' }) }, name: { get: async () => ({ name: title }) }, permissions: { pendingRequests: async () => ({ items: pending }) } },
    }
    vi.resetModules()
    // @ts-expect-error It is plain JavaScript, because Copilot can't load anything else.
    await import('../../copilot/ever-tower/extension.mjs')
    await vi.waitFor(() => expect(existsSync(join(dir, `${process.pid}.sock`))).toBe(true))
  })
  afterEach(() => {
    delete process.env.EVER_TOWER_COPILOT_DIR
    rmSync(dirname(dir), { recursive: true, force: true })
  })
  const link = () => createPiLink(dir, 1000, 'copilot')

  it('is only open to the user, and tells what the session does', async () => {
    expect(statSync(dir).mode & 0o777).toBe(0o700)
    await vi.waitFor(() => expect(statSync(join(dir, `${process.pid}.sock`)).mode & 0o777).toBe(0o600))
    expect(await link().list()).toMatchObject([{ sessionId: 'c1', cwd: '/x', name: 'Logo', busy: false, waiting: false }])
    active = true
    handlers['elicitation.requested']!({ data: { requestId: 'q' } })
    expect(await link().list()).toMatchObject([{ busy: true, waiting: true }])
    handlers['elicitation.completed']!({ data: { requestId: 'q' } })
    expect(await link().list()).toMatchObject([{ waiting: false }])
    pending = [{}]
    expect(await link().list()).toMatchObject([{ waiting: true }])
  })
  it('tells which role is active, and nothing when Copilot doesn’t say', async () => {
    const role = async () => { const [found] = await link().list(); return found && 'active' in found ? found.active : 'unknown' }
    expect(await role()).toBe('unknown')
    const { rpc } = (globalThis as unknown as { copilot: { rpc: Record<string, unknown> } }).copilot
    rpc.agent = { getCurrent: async () => ({ agent: null }) }
    expect(await role()).toBeNull()
    rpc.agent = { getCurrent: async () => ({ agent: { name: 'critic', path: '/x/critic.md', tools: ['Read'], description: 'Private' } }) }
    expect(await role()).toEqual({ name: 'critic', path: '/x/critic.md', tools: ['Read'] })
  })
  it('has a short name, also while Copilot uses the first message as one', async () => {
    title = `Fix the logo\nand ${'more '.repeat(50)}`
    expect(await link().list()).toMatchObject([{ name: 'Fix the logo' }])
    title = 'word '.repeat(50)
    expect((await link().list())[0]!.name).toMatch(/^(word ){11}word…$/)
    title = null
    expect(await link().list()).toMatchObject([{ name: null }])
  })
  it('passes on each message once, with its ID, and only to its own session', async () => {
    const message = { id: 'm1', text: 'One\nčć "two"', urgent: false }
    expect(await link().send('c1', message)).toEqual({ ok: true, msgId: 'm1', exact: true })
    await link().send('c1', message)
    expect(send.mock.calls).toEqual([[{ prompt: 'One\nčć "two"', mode: 'enqueue', clientTurnId: 'm1' }]])
    await link().send('c1', { ...message, id: 'm2', urgent: true })
    expect(send).toHaveBeenLastCalledWith({ prompt: 'One\nčć "two"', mode: 'immediate', clientTurnId: 'm2' })
    expect(await link().send('gone', message)).toEqual({ ok: false, reason: 'This Copilot session is no longer open.', unknown: false })
  })
  it('says when Copilot refused a message, which can then be sent again', async () => {
    send.mockRejectedValueOnce(new Error('no'))
    const message = { id: 'm1', text: 'Hi', urgent: false }
    expect(await link().send('c1', message)).toMatchObject({ ok: false, reason: 'Copilot refused the message.' })
    expect(await link().send('c1', message)).toMatchObject({ ok: true })
  })
})

it('Copilot’s files are read where the setup command puts the add-on', () => {
  expect(loadConfig('/nowhere/config.json', defaults({})).copilot?.dir).toBe(join(homedir(), '.copilot'))
  expect(loadConfig('/nowhere/config.json', defaults({ COPILOT_HOME: '/x/other' })).copilot?.dir).toBe('/x/other')
})

describe('people in Copilot', () => {
  let root: string, config: Config, store: Store, inCopilot: AddOnSession[], inPi: PiSession[], agents: object[]
  let c: ReturnType<typeof createCollector>, app: ReturnType<typeof buildServer>
  const send = vi.fn(async (_session: string, m: { id: string; text: string }) => ({ ok: true as const, msgId: m.id, exact: true }))
  const news = () => join(root, 'ever-news')
  const write = (id: string, ...lines: string[]) => {
    const file = copilotFile(join(root, '.copilot'), id)
    mkdirSync(dirname(file), { recursive: true })
    appendFileSync(file, lines.map((l) => `${l}\n`).join(''))
  }
  const session = (o: Partial<AddOnSession> = {}): AddOnSession => ({ sessionId: 'c1', cwd: news(), name: 'Logo', busy: false, waiting: false, ...o })
  const post = (url: string, payload: object) => app.inject({ method: 'POST', url, payload, headers: { host: 'localhost:4317' } })
  const look = async () => { c.tick(); await c.refreshStates() }
  const add = async (name = 'Tom W News', o: object = {}) => {
    const answer = await post('/api/people', { sessionId: 'c1', name, role: 'worker', photo: '/faces/tom.jpg', ...o })
    return { status: answer.statusCode, person: answer.json() as { id: string; message?: string } }
  }
  const of = (id: string) => c.states().find((s) => s.personId === id)!

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'tower-'))
    config = {
      ...piConfig, claudeDir: join(root, '.claude'), dataDir: join(root, 'data'), repos: piConfig.repos.map((r) => ({ ...r, path: join(root, r.name) })),
      pi: { dir: join(root, '.pi'), linkDir: join(root, 'link'), people: [{ path: root, person: 'max' }] }, copilot: { dir: join(root, '.copilot'), linkDir: join(root, 'cp') },
    }
    mkdirSync(join(root, '.claude/projects'), { recursive: true })
    mkdirSync(join(root, '.claude/agents'))
    writeFileSync(join(root, '.claude/agents/researcher.md'), '---\nname: researcher\ntools: Read\n---\nFind it.\n')
    store = openStore(':memory:', config)
    inCopilot = []
    inPi = []
    agents = []
    send.mockClear()
    c = createCollector({ config, store, listAgents: async () => JSON.stringify(agents), listPi: async () => inPi, listCopilot: async () => inCopilot })
    app = buildServer({ config, store, collector: c, outbox: createOutbox({ store, courier: vi.fn(), copilot: { send }, states: c.states, onChange: c.outgoingChanged }) })
  })

  it('are nobody until the user says who they are, also in a project with a worker', async () => {
    write('c1', cp.start('c1', news()), cp.answer('Private so far.'))
    inCopilot = [session()]
    await look()
    expect(c.running()).toEqual([{ sessionId: 'c1', name: 'GitHub Copilot session', project: 'ever-news', path: news(), status: 'idle', tool: 'copilot' }])
    // The name can be the user's first message.
    expect(JSON.stringify([c.running(), c.choicesFor('c1')])).not.toContain('Logo')
    expect(c.items()).toEqual([])
    const { status, person } = await add()
    expect(status).toBe(201)
    expect(c.running()).toEqual([])
    expect(c.items()).toMatchObject([{ kind: 'closing', text: 'Private so far.', tool: 'copilot', from: { personId: person.id } }])
    expect(of(person.id)).toMatchObject({ status: 'idle', sessions: ['Logo'], restart: `cd '${news()}' && copilot --resume c1` })
    expect(c.warnings()).toEqual([])
  })
  it('show when they work or wait for the user, and are offline when closed', async () => {
    inCopilot = [session()]
    await look()
    const { person } = await add()
    inCopilot = [session({ busy: true })]
    await look()
    expect(of(person.id).status).toBe('working')
    inCopilot = [session({ busy: true, waiting: true })]
    await look()
    expect(of(person.id).status).toBe('waiting')
    inCopilot = []
    await look()
    expect(of(person.id)).toMatchObject({ status: 'offline', sessions: [] })
    expect(of(person.id)).not.toHaveProperty('asleep')
  })
  it('get messages, and only the ID says that one was read', async () => {
    write('c1', cp.start('c1', news()), cp.answer('Shall I merge it?', { at: at(-1), id: 'q' }))
    inCopilot = [session()]
    await look()
    const { person } = await add()
    expect(c.items()).toMatchObject([{ forYou: 'open' }])
    const id = randomUUID()
    const answer = await post('/api/messages', { id, to: [{ personId: person.id, session: 'Logo' }], text: 'Yes', urgent: true, answers: 'c1:q' })
    expect(answer.statusCode).toBeLessThan(300)
    expect(send).toHaveBeenCalledWith('c1', { id: `${id}:${person.id}`, text: 'URGENT\nYes', urgent: true })
    const reply = () => c.items().find((i) => i.via === 'reply')?.outgoing?.state
    write('c1', cp.prompt('URGENT\nYes', { at: at(1) }))
    c.tick()
    await vi.waitFor(() => expect(reply()).toBe('sent'))
    write('c1', cp.prompt('URGENT\nYes', { at: at(2), clientTurnId: `${id}:${person.id}` }))
    c.tick()
    expect(reply()).toBe('read')
    expect(c.items().find((i) => i.kind === 'closing')).toMatchObject({ forYou: 'done' })
  })
  describe('with roles', () => {
    const own = () => join(root, 'own')
    const file = (name: string, tools = 'Read, Grep', text = 'Do it.') => `---\nname: ${name}\ntools: ${tools}\n---\n${text}\n`
    const active = (name: string, tools: string[] | null = ['Read', 'Grep'], path: string | null = join(root, '.copilot/agents/ever-tower-own', `${name}.md`)) => session({ active: { name, path, tools } })
    const link = () => {
      mkdirSync(join(root, '.copilot/agents'), { recursive: true })
      symlinkSync(own(), join(root, '.copilot/agents/ever-tower-own'))
      symlinkSync(join(import.meta.dirname, '../../roles'), join(root, '.copilot/agents/ever-tower'))
    }
    const see = async (s: AddOnSession) => { inCopilot = [s]; await look() }
    const obstacle = (role: string) => c.choicesFor('c1')!.roles.find((r) => r.name === role)!.obstacle
    const change = (id: string, role: string) => app.inject({ method: 'PATCH', url: `/api/people/${id}`, payload: { role }, headers: { host: 'localhost:4317' } })
    beforeEach(() => {
      rmSync(join(root, '.claude/agents/researcher.md'))
      mkdirSync(own())
      mkdirSync(join(root, '.copilot'))
      writeFileSync(join(root, '.copilot/settings.json'), '{}')
      for (const name of ['researcher', 'critic']) writeFileSync(join(own(), `${name}.md`), file(name))
      store.saveRole({ id: 'critic', name: 'critic', description: '' })
      config = { ...config, rolesDir: own() }
      c = createCollector({ config, store, listAgents: async () => JSON.stringify(agents), listPi: async () => inPi, listCopilot: async () => inCopilot })
      app = buildServer({ config, store, collector: c, outbox: createOutbox({ store, courier: vi.fn(), copilot: { send }, states: c.states, onChange: c.outgoingChanged }) })
    })
    it('ask for the setup first, then say how to get one', async () => {
      await see(session({ active: null }))
      expect(obstacle('critic')).toMatchObject({ reason: expect.stringContaining('GitHub Copilot can’t use them yet'), ways: [{ steps: [{ command: expect.stringMatching(/npm run setup$/) }] }] })
      link()
      await look()
      const commands = obstacle('critic')!.ways.flatMap((w) => w.steps).map((s) => s.command ?? s.text)
      expect(commands).toEqual([expect.stringContaining('/agent in its console and choose “critic”'), expect.stringContaining('/exit'), `cd '${news()}' && copilot --resume c1 --agent critic`, `cd '${news()}' && copilot --agent critic`])
      expect((await add('Tom C News', { role: 'critic' })).status).toBe(409)
    })
    it('have exactly the role that Copilot says is active', async () => {
      link()
      await see(active('critic'))
      expect(obstacle('critic')).toBeNull()
      expect(obstacle('worker')?.reason).toContain('“critic” is active')
      expect(obstacle('researcher')?.reason).toContain('“critic” is active in this session, not researcher')
      const { status, person } = await add('Tom C News', { role: 'critic' })
      expect(status).toBe(201)
      expect(of(person.id)).not.toHaveProperty('roleProblem')
    })
    it('get nothing sent any more once the role is gone, was switched, or its tools have changed', async () => {
      link()
      await see(active('critic'))
      const { person } = await add('Tom C News', { role: 'critic' })
      const message = async () => { await post('/api/messages', { id: randomUUID(), to: [{ personId: person.id, session: 'Logo' }], text: 'Hi', urgent: false, answers: null }); await new Promise((r) => setTimeout(r, 20)) }
      await see(session({ active: null }))
      expect(of(person.id).roleProblem?.reason).toContain('doesn’t have the role “critic”')
      await message()
      await see(active('researcher'))
      expect(of(person.id).roleProblem?.reason).toContain('not critic')
      await see(active('critic', null))
      expect(of(person.id).roleProblem?.reason).toContain('have changed')
      await message()
      expect(send).not.toHaveBeenCalled()
      await see(active('critic', ['Grep', 'Read']))
      expect(of(person.id)).not.toHaveProperty('roleProblem')
      await message()
      expect(send).toHaveBeenCalledTimes(1)
    })
    it('never take another file with the same name for the role', async () => {
      link()
      await see(active('critic', ['Read', 'Grep'], join(root, '.copilot/agents/critic.md')))
      expect(obstacle('critic')).toMatchObject({ reason: expect.stringContaining(join(root, '.copilot/agents/critic.md')), ways: [{ title: 'Rename one of them' }] })
      await see(active('critic', ['Read', 'Grep'], null))
      expect(obstacle('critic')?.reason).toContain('another file')
    })
    it('need an add-on that tells the role, but workers go on without', async () => {
      link()
      await see(session())
      expect(obstacle('worker')).toBeNull()
      expect(obstacle('critic')).toMatchObject({ reason: expect.stringContaining('too old'), ways: [{ steps: [{ command: expect.stringMatching(/npm run setup$/) }, { command: `cd '${news()}' && copilot --resume c1` }] }] })
    })
    it('can change their role in the same session', async () => {
      link()
      write('c1', cp.start('c1', news()), cp.answer('Hi.'))
      await see(session({ active: null }))
      const { person } = await add()
      expect((await change(person.id, 'critic')).statusCode).toBe(409)
      await see(active('critic'))
      expect(of(person.id).roleProblem?.reason).toContain('isn’t a standard worker')
      expect((await change(person.id, 'critic')).statusCode).toBeLessThan(300)
      await look()
      expect(of(person.id)).not.toHaveProperty('roleProblem')
      inCopilot = []
      await look()
      expect(JSON.stringify(c.problemOfChange(person.id, 'researcher'))).toContain('copilot --resume c1 --agent researcher')
    })
    it('are refused where Copilot can’t keep the limits or can’t do the work', async () => {
      link()
      const says = async (text: string) => { writeFileSync(join(own(), 'critic.md'), text); await see(active('critic')); return obstacle('critic')?.reason }
      expect(await says(file('critic', 'Read, SendMessage'))).toContain('The tools in the file')
      expect(await says(file('critic', 'Read, NotebookEdit'))).toContain('doesn’t have what the role needs: NotebookEdit')
      expect(await says(file('critic', 'Read, Bash(git log)'))).toContain('Bash(git log)')
      expect(await says(file('critic', 'Read, Edit'))).toContain('both “Edit” and “Write”')
      expect(await says('---\nname: critic\ndisallowedTools: Bash\n---\nDo it.\n')).toContain('disallowedTools')
      writeFileSync(join(root, '.claude/agents/film.md'), file('film'))
      store.saveRole({ id: 'film', name: 'film', description: '' })
      await see(session({ active: null }))
      expect(obstacle('film')?.reason).toContain('only Claude Code reads')
    })
    it('say in the list of roles whether Copilot can have them', async () => {
      const state = async (name: string) => { const { roles } = (await app.inject({ url: '/api/state', headers: { host: 'localhost:4317' } })).json<TowerState>(); return roles.find((r) => r.name === name)?.copilot }
      expect(await state('critic')).toEqual({ state: 'setup' })
      link()
      expect(await state('critic')).toEqual({ state: 'ready', note: 'It can’t write to other agents there.' })
      expect(await state('writer')).toEqual({ state: 'ready', note: expect.stringContaining('no search engine') })
      expect(await state('liaison')).toEqual({ state: 'no', note: expect.stringContaining('SendMessage') })
    })
  })
  it('move here from Claude Code and on to pi, as the same person', async () => {
    const dir = join(root, '.claude/projects', news().replace(/[^a-zA-Z0-9]/g, '-'))
    mkdirSync(dir, { recursive: true })
    appendFileSync(join(dir, 's.jsonl'), `${fx.closing('From Claude.', { sessionId: 's', cwd: news(), id: 'k' })}\n`)
    inCopilot = [session()]
    await look()
    expect(c.items()).toMatchObject([{ from: { personId: 'news-worker' } }])
    expect(c.choicesFor('c1')!.returning.find((p) => p.id === 'news-worker')).toMatchObject({ movesFrom: 'claude', obstacle: null })
    expect((await post('/api/people/news-worker/sessions', { sessionId: 'c1' })).statusCode).toBe(204)
    write('c1', cp.start('c1', news()), cp.answer('From Copilot.', { at: at(-3) }))
    await look()
    expect(of('news-worker')).toMatchObject({ status: 'idle', elsewhere: [{ tool: 'claude', restart: `cd '${news()}' && claude --resume s` }] })
    expect(store.people().find((p) => p.id === 'news-worker')).toMatchObject({ tool: 'copilot' })
    // A new session in Claude Code would be somebody's work twice.
    inPi = [pi.open('p1', news())]
    await look()
    expect(c.choicesFor('p1')!.returning.find((p) => p.id === 'news-worker')?.obstacle?.reason).toContain('open in GitHub Copilot')
    inCopilot = []
    await look()
    expect((await post('/api/people/news-worker/sessions', { sessionId: 'p1' })).statusCode).toBe(204)
    expect(of('news-worker').elsewhere).toEqual([{ tool: 'claude', restart: expect.stringContaining('claude --resume s') }, { tool: 'copilot', restart: `cd '${news()}' && copilot --resume c1` }])
    expect(c.items().map((i) => i.text)).toEqual(expect.arrayContaining(['From Claude.', 'From Copilot.']))
    expect(new Set(c.items().map((i) => (i.from.type === 'person' ? i.from.personId : '')))).toEqual(new Set(['news-worker']))
  })
  it('have to close an old session here before they get another role in Claude Code', async () => {
    inCopilot = [session()]
    await look()
    const goOn = async (sessionId: string) => (await post('/api/people/news-worker/sessions', { sessionId })).body
    expect(await goOn('c1')).toBe('')
    inCopilot = []
    const dir = join(root, '.claude/projects', news().replace(/[^a-zA-Z0-9]/g, '-'))
    mkdirSync(dir, { recursive: true })
    appendFileSync(join(dir, 'm.jsonl'), `${fx.closing('In Claude.', { sessionId: 'm', cwd: news(), id: 'k' })}\n`)
    agents = [{ sessionId: 'm', name: 'Weather', cwd: news(), status: 'idle', kind: 'interactive', pid: 1 }]
    await look()
    expect(await goOn('m')).toBe('')
    await look()
    expect(c.problemOfChange('news-worker', 'researcher')?.reason).not.toContain('Copilot')
    inCopilot = [session()]
    await look()
    const problem = c.problemOfChange('news-worker', 'researcher')
    expect(problem?.reason).toContain('open in GitHub Copilot')
    expect(JSON.stringify(problem?.ways)).toContain('/exit')
  })
  it('stay the same after a removal, but a new session is nobody’s', async () => {
    write('c1', cp.start('c1', news()), cp.answer('Hi.'))
    inCopilot = [session()]
    await look()
    const { person } = await add()
    await app.inject({ method: 'DELETE', url: `/api/people/${person.id}`, headers: { host: 'localhost:4317' } })
    await look()
    expect(c.items()).toEqual([])
    expect(c.choicesFor('c1')).toMatchObject({ before: { name: 'Tom W News', isTheirs: true } })
    inCopilot = [session({ sessionId: 'c2' })]
    await look()
    expect(c.choicesFor('c2')).not.toHaveProperty('before')
  })
  it('are lost when their history is gone', async () => {
    write('c1', cp.start('c1', news()), cp.answer('Hi.'))
    inCopilot = [session()]
    await look()
    const { person } = await add()
    inCopilot = []
    rmSync(join(root, '.copilot'), { recursive: true })
    await look()
    expect(of(person.id)).toMatchObject({ lost: { ways: [{ steps: [{ command: `cd '${news()}' && copilot` }, {}] }] } })
    expect(of(person.id)).toMatchObject({ canMeetSuccessor: true })
    inCopilot = [session({ sessionId: 'c2' })]
    await look()
    expect(c.choicesFor('c2')!.successors).toMatchObject([{ id: person.id, obstacle: null }])
  })
})
