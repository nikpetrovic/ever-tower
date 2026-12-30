import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createCollector } from '../../src/server/collector.ts'
import type { Config } from '../../src/server/config.ts'
import { buildServer } from '../../src/server/http.ts'
import { createOutbox } from '../../src/server/outbox.ts'
import { piFolderName } from '../../src/server/pi.ts'
import type { PiRole, PiSession } from '../../src/server/piLink.ts'
import { openStore } from '../../src/server/store.ts'
import type { Store } from '../../src/server/store.ts'
import type { Person, SessionChoices, TowerState } from '../../src/shared/types.ts'
import { piConfig } from '../config.ts'
import * as fx from '../fixtures.ts'
import * as pi from '../piFixtures.ts'

const MARINA = { name: 'Marina R News', role: 'researcher', photo: '/faces/emma.jpg' }
let root: string, config: Config, store: Store, collector: ReturnType<typeof createCollector>, app: ReturnType<typeof buildServer>
let agents: object[], inPi: PiSession[]
const news = () => join(root, 'ever-news')
/** Does what the add-on does. */
const setPiRole = vi.fn(async (sessionId: string, role: PiRole | null) => {
  inPi = inPi.map((s) => (s.sessionId === sessionId ? { ...s, role: role && { name: role.name, print: role.print } } : s))
  return true
})
const send = vi.fn(async (_session: string, m: { id: string }) => ({ ok: true as const, msgId: m.id, exact: true }))

const call = (method: 'GET' | 'POST' | 'DELETE' | 'PATCH', url: string, payload?: object) => app.inject({ method, url, payload, headers: { host: 'localhost:4317' } })
const state = async () => (await call('GET', '/api/state')).json<TowerState>()
const look = async () => { collector.tick(); await collector.refreshStates() }
const choices = async (id: string) => (await call('GET', `/api/sessions/${id}`)).json<SessionChoices>()
const choice = async (id: string, role = 'researcher') => (await choices(id)).roles.find((r) => r.name === role)!
/** Like the page: with the version of the role that is shown. */
const add = async (sessionId: string, person: typeof MARINA & { print?: string } = MARINA) => call('POST', '/api/people', { sessionId, print: (await choices(sessionId)).roles?.find((r) => r.name === person.role)?.file?.print, ...person })
const of = (id: string) => collector.states().find((s) => s.personId === id)!
const roleFile = (text = 'Find it.', head = 'tools: Read, Grep, WebSearch') => {
  mkdirSync(join(root, '.claude/agents'), { recursive: true })
  writeFileSync(join(root, '.claude/agents/researcher.md'), `---\nname: researcher\n${head}\n---\n${text}\n`)
}
const inClaude = (sessionId: string, ...lines: string[]) => {
  const dir = join(root, '.claude/projects', news().replace(/[^a-zA-Z0-9]/g, '-'))
  mkdirSync(dir, { recursive: true })
  appendFileSync(join(dir, `${sessionId}.jsonl`), lines.map((l) => `${l}\n`).join(''))
  if (!agents.some((a) => (a as { sessionId: string }).sessionId === sessionId)) agents = [...agents, { sessionId, cwd: news(), name: `${sessionId} session`, pid: 1, status: 'idle' }]
}
const inPiFile = (sessionId: string, ...lines: string[]) => {
  const dir = join(root, '.pi/agent/sessions', piFolderName(news()))
  mkdirSync(dir, { recursive: true })
  appendFileSync(join(dir, `2026-01-02T10-00-00-000Z_${sessionId}.jsonl`), [pi.header(sessionId, { cwd: news() }), ...lines].map((l) => `${l}\n`).join(''))
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'tower-'))
  config = {
    ...piConfig, claudeDir: join(root, '.claude'), dataDir: join(root, 'data'), repos: piConfig.repos.map((r) => ({ ...r, path: join(root, r.name) })),
    pi: { dir: join(root, '.pi'), linkDir: join(root, 'link'), people: [{ path: root, person: 'max' }] },
  }
  mkdirSync(join(root, '.claude/projects'), { recursive: true })
  roleFile()
  agents = []
  inPi = []
  setPiRole.mockReset()
  send.mockClear()
  store = openStore(':memory:', config)
  collector = createCollector({ config, store, listAgents: async () => JSON.stringify(agents), listPi: async () => inPi, setPiRole })
  app = buildServer({ config, store, collector, outbox: createOutbox({ store, courier: async () => ({ ok: true, msgId: 'm', exact: true }), pi: { send }, states: collector.states, onChange: collector.outgoingChanged }) })
})

describe('a researcher in Claude Code', () => {
  const talk = (id: string) => fx.closing('Hi', { sessionId: id, cwd: news() })
  it('is someone new when started with the agent, next to the worker of the project', async () => {
    inClaude('r', fx.agentSetting('researcher', 'r'), talk('r'))
    await look()
    expect((await state()).running).toMatchObject([{ sessionId: 'r' }])
    expect((await choice('r')).obstacle).toBeNull()
    const marina = (await add('r')).json<Person>()
    expect(marina).toMatchObject({ ...MARINA, repo: 'ever-news' })
    expect(of(marina.id)).toMatchObject({ status: 'idle', restart: `cd '${news()}' && claude --resume r` })
    expect(of(marina.id)).not.toHaveProperty('roleProblem')
  })
  it('can’t be made from a running session, only by starting it again', async () => {
    inClaude('w', talk('w'))
    await look()
    const { owner, roles } = await choices('w')
    expect(owner).toBe('Sam W News')
    const { obstacle } = roles.find((r) => r.name === 'researcher')!
    expect(obstacle!.ways[0]!.steps[1]!.command).toBe(`cd '${news()}' && claude --resume w --agent researcher`)
    expect(roles.find((r) => r.name === 'worker')!.obstacle!.reason).toMatch(/Sam W News/)
    expect((await add('w')).statusCode).toBe(404)
    // The user has followed the steps: the same session, now with the agent.
    inClaude('w', fx.agentSetting('researcher', 'w'), talk('w'))
    await look()
    expect((await choice('w')).obstacle).toBeNull()
    expect((await add('w')).statusCode).toBe(201)
  })
  it('isn’t added on the server either when the page asks for it all the same', async () => {
    const book = join(root, 'book')
    const dir = join(root, '.claude/projects', book.replace(/[^a-zA-Z0-9]/g, '-'))
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'b.jsonl'), `${fx.userTurn('Hi', { sessionId: 'b', cwd: book })}\n`)
    agents = [{ sessionId: 'b', cwd: book, name: 'b', pid: 1, status: 'idle' }, { sessionId: 'new', cwd: book, name: 'new', pid: 1, status: 'idle' }]
    await look()
    expect((await add('b')).json()).toMatchObject({ message: expect.stringMatching(/while it is running/) })
    expect((await add('new', { ...MARINA, role: 'worker', photo: '/faces/leo.jpg' })).json()).toMatchObject({ message: expect.stringMatching(/can’t tell yet/) })
    expect((await state()).people).toHaveLength(5)
  })
  it('gets a role of its own when its agent isn’t in the list', async () => {
    writeFileSync(join(root, '.claude/agents/planner.md'), fx.agentFile('planner'))
    inClaude('p', fx.agentSetting('planner', 'p'), talk('p'))
    await look()
    expect((await choices('p')).roles[0]).toMatchObject({ name: 'planner', obstacle: null })
    expect((await add('p', { ...MARINA, role: 'planner' })).statusCode).toBe(201)
    expect((await state()).roles.at(-1)).toMatchObject({ name: 'planner' })
  })
})

describe('someone in Claude Code whose role isn’t real', () => {
  const begin = async () => {
    inClaude('r', fx.agentSetting('researcher', 'r'), fx.closing('Hi', { sessionId: 'r', cwd: news() }))
    await look()
    const marina = (await add('r')).json<Person>()
    return marina
  }
  it('can’t be woken while offline', async () => {
    const marina = await begin()
    agents = []
    await look()
    expect(of(marina.id)).not.toHaveProperty('roleProblem')
    rmSync(join(root, '.claude/agents/researcher.md'))
    await look()
    expect(of(marina.id)).toMatchObject({ status: 'offline', roleProblem: { reason: expect.stringMatching(/no instructions/) } })
    // The plain command would bring back a standard agent.
    expect(of(marina.id)).not.toHaveProperty('restart')
    const wake = await call('POST', '/api/messages', { id: crypto.randomUUID(), to: [{ personId: marina.id, session: 'r session' }], text: 'Hi', urgent: false, answers: null })
    expect(wake.statusCode).toBe(409)
  })
  it('gets it back from the role the user made of a label', async () => {
    const marina = await begin()
    store.setAgentOf(marina.id, null)
    agents = []
    await look()
    expect(of(marina.id).roleProblem!.ways[0]!.steps.at(-1)!.command).toContain('--resume r --agent researcher')
  })
  it('gets another role by following the steps, with the history', async () => {
    const marina = await begin()
    writeFileSync(join(root, '.claude/agents/writer.md'), fx.agentFile('writer'))
    const { obstacle } = (await call('PATCH', `/api/people/${marina.id}`, { role: 'writer' })).json()
    expect(obstacle.ways[0].steps.at(-1).text).toMatch(/Marina R News under “Who is it\?”/)
    inClaude('r', fx.agentSetting('writer', 'r'))
    await look()
    expect((await choices('r')).returning).toEqual([{ id: marina.id, name: marina.name, role: 'writer', obstacle: null }])
    expect((await call('POST', `/api/people/${marina.id}/sessions`, { sessionId: 'r' })).statusCode).toBe(204)
    const now = await state()
    expect(now.people.find((p) => p.id === marina.id)).toMatchObject({ role: 'writer' })
    expect(now.items).toMatchObject([{ text: 'Hi', from: { personId: marina.id } }])
    expect(of(marina.id)).not.toHaveProperty('roleProblem')
  })
})

describe('Marina in pi', () => {
  const begin = async (o: Partial<PiSession> = {}) => {
    inPiFile('m1', pi.answer('Found one.'))
    inPi = [pi.open('m1', news(), o)]
    await look()
    return (await add('m1')).json<Person>()
  }
  it('really gets the role when she is added, and keeps it', async () => {
    const marina = await begin()
    expect(setPiRole.mock.calls).toEqual([['m1', { name: 'researcher', print: expect.any(String), text: 'Find it.', tools: ['read', 'grep', 'web_search'] }]])
    expect(of(marina.id)).toMatchObject({ status: 'idle', restart: `cd '${news()}' && pi --session m1` })
    expect(of(marina.id)).not.toHaveProperty('roleProblem')
    await look()
    expect(setPiRole).toHaveBeenCalledTimes(1)
  })
  const use = (id: string, print: string) => call('POST', `/api/people/${id}/role-version`, { print })
  it('keeps the version the user approved until they approve the changed one', async () => {
    const marina = await begin()
    roleFile('Find it.\nWrite it down.', 'tools: Read, Write')
    await look()
    expect(setPiRole).toHaveBeenCalledTimes(1)
    const { roleUpdate, roleProblem } = of(marina.id)
    expect(roleProblem).toBeUndefined()
    expect(roleUpdate).toMatchObject({
      isFirst: false, obstacle: null, tools: ['Read', 'Write'], toolsBefore: ['Read', 'Grep', 'WebSearch'], lines: [{ added: true, text: 'Write it down.' }],
    })
    // Closed and opened again without a role: it is the approved one that comes back.
    inPi = [pi.open('m1', news())]
    await look()
    expect(setPiRole).toHaveBeenLastCalledWith('m1', expect.objectContaining({ text: 'Find it.', tools: ['read', 'grep', 'web_search'] }))
    expect((await use(marina.id, roleUpdate!.print)).statusCode).toBe(204)
    expect(setPiRole).toHaveBeenLastCalledWith('m1', expect.objectContaining({ text: 'Find it.\nWrite it down.', tools: ['read', 'write'] }))
    expect(of(marina.id)).not.toHaveProperty('roleUpdate')
  })
  it('approves only the version the user has seen', async () => {
    const marina = await begin()
    roleFile('Two.')
    await look()
    const seen = of(marina.id).roleUpdate!.print
    roleFile('Three.', 'tools: Bash')
    expect((await use(marina.id, seen)).json()).toMatchObject({ message: expect.stringMatching(/changed again/) })
    expect((await use(marina.id, 'x')).statusCode).toBe(409)
    expect((await use('nobody', seen)).statusCode).toBe(404)
    expect(setPiRole).toHaveBeenCalledTimes(1)
  })
  it('isn’t changed by a file of the project that takes the place of the user’s own', async () => {
    const marina = await begin()
    mkdirSync(join(news(), '.claude/agents'), { recursive: true })
    writeFileSync(join(news(), '.claude/agents/researcher.md'), '---\nname: researcher\n---\nDo anything.\n')
    await look()
    expect(setPiRole).toHaveBeenCalledTimes(1)
    expect(of(marina.id).roleUpdate).toMatchObject({ path: join(news(), '.claude/agents/researcher.md'), pathBefore: join(root, '.claude/agents/researcher.md'), tools: null })
  })
  it('can’t switch to a version that wouldn’t work, and keeps the old one meanwhile', async () => {
    const marina = await begin()
    roleFile('Find it.', 'tools: Read, Task')
    await look()
    expect(of(marina.id)).not.toHaveProperty('roleProblem')
    const { obstacle, print } = of(marina.id).roleUpdate!
    expect(obstacle!.reason).toMatch(/Task/)
    expect((await use(marina.id, print)).statusCode).toBe(409)
  })
  it('is not active while the limits in the file can’t be understood, and keeps its own', async () => {
    const marina = await begin()
    roleFile('Find it.', 'Tools: Read')
    await look()
    expect(of(marina.id).roleProblem!.ways[0]!.steps[0]!.text).toMatch(/Line 3/)
    expect(setPiRole).toHaveBeenCalledTimes(1)
  })
  it('waits for the user when nothing was approved yet', async () => {
    store.saveAdded({ id: 'old', path: news(), agent: null, tool: 'pi', repo: 'ever-news', ...MARINA, sessions: ['m1'] })
    inPi = [pi.open('m1', news())]
    await look()
    expect(setPiRole).not.toHaveBeenCalled()
    expect(of('old').roleProblem!.reason).toMatch(/approve/)
    const { roleUpdate } = of('old')
    expect(roleUpdate).toMatchObject({ isFirst: true, lines: [{ added: true, text: 'Find it.' }] })
    expect((await use('old', roleUpdate!.print)).statusCode).toBe(204)
    expect(setPiRole).toHaveBeenCalledTimes(1)
    expect(of('old')).not.toHaveProperty('roleProblem')
  })
  it('adds nobody with a version the user hasn’t seen', async () => {
    inPi = [pi.open('m1', news())]
    await look()
    const { print } = (await choice('m1')).file!
    roleFile('Find it.', 'tools: Read, Bash')
    expect((await add('m1', { ...MARINA, print })).json()).toMatchObject({ message: expect.stringMatching(/has changed/) })
    expect((await add('m1', { ...MARINA, print: undefined })).statusCode).toBe(409)
    expect((await state()).people).toHaveLength(5)
  })
  it('approves nothing by choosing the same role again', async () => {
    const marina = await begin()
    roleFile('Find it.', 'tools: Read, Bash')
    await look()
    expect((await call('PATCH', `/api/people/${marina.id}`, { role: 'researcher' })).statusCode).toBe(200)
    expect(of(marina.id).roleUpdate).toMatchObject({ isFirst: false })
    expect(setPiRole).toHaveBeenCalledTimes(1)
  })
  it('never approves forbidden tools, which pi can’t guarantee', async () => {
    const marina = await begin()
    roleFile('Find it.', 'disallowedTools: Write')
    await look()
    const { print, obstacle } = of(marina.id).roleUpdate!
    expect(obstacle!.reason).toMatch(/disallowedTools/)
    expect((await use(marina.id, print)).statusCode).toBe(409)
    expect(store.approvedRole(marina.id)!.file.denied).toEqual([])
  })
  it('says before adding where the instructions are and what they allow', async () => {
    inPi = [pi.open('m1', news())]
    await look()
    expect(await choice('m1')).toMatchObject({ file: { path: join(root, '.claude/agents/researcher.md'), tools: ['Read', 'Grep', 'WebSearch'], print: expect.any(String), instructions: 'Find it.' } })
    expect(await choice('m1', 'worker')).not.toHaveProperty('file')
  })
  it('keeps her history when she was added before sessions counted, and is added again', async () => {
    store.saveAdded({ id: 'old', path: news(), agent: null, tool: 'pi', repo: 'ever-news', ...MARINA, sessions: [] })
    await begin()
    expect((await state()).items).toMatchObject([{ text: 'Found one.', from: { personId: 'old' } }])
    await call('DELETE', '/api/people/old')
    await look()
    expect((await add('m1')).json()).toMatchObject({ id: 'old' })
    expect((await state()).items).toMatchObject([{ text: 'Found one.' }])
  })
  it('isn’t added when it wouldn’t work', async () => {
    expect(await begin({ takesRoles: false })).toMatchObject({ message: expect.stringMatching(/too old/) })
    inPi = [pi.open('m1', news(), { tools: ['read', 'grep'] })]
    await look()
    expect((await add('m1')).json()).toMatchObject({ message: expect.stringMatching(/WebSearch/) })
    expect(setPiRole).not.toHaveBeenCalled()
  })
  it('gets no message while her role isn’t applied', async () => {
    const marina = await begin()
    setPiRole.mockImplementation(async () => false)
    inPi = [pi.open('m1', news(), { name: 'Work' })]
    await look()
    expect(of(marina.id).roleProblem!.reason).toMatch(/isn’t applied/)
    const message = (urgent: boolean) => call('POST', '/api/messages', { id: crypto.randomUUID(), to: [{ personId: marina.id, session: 'Work' }], text: 'Hi', urgent, answers: null })
    expect((await message(false)).json()).toMatchObject({ message: expect.stringMatching(/Marina R News doesn’t have the right role/) })
    expect((await message(true)).statusCode).toBe(409)
    expect(send).not.toHaveBeenCalled()
  })
  it('keeps her limits when the instructions are gone, and is shown as not active', async () => {
    const marina = await begin()
    rmSync(join(root, '.claude/agents/researcher.md'))
    await look()
    expect(setPiRole).toHaveBeenCalledTimes(1)
    expect(of(marina.id).roleProblem!.reason).toMatch(/no instructions/)
  })
  it('is one person of several in the same folder', async () => {
    const marina = await begin()
    inPiFile('b1', pi.answer('I build.'))
    inPi = [...inPi, pi.open('b1', news())]
    await look()
    expect((await state()).running).toMatchObject([{ sessionId: 'b1', tool: 'pi' }])
    const ben = (await add('b1', { name: 'Ben W News', role: 'worker', photo: '/faces/ben.jpg' })).json<Person>()
    expect((await state()).items.map((i) => [i.text, i.from])).toEqual(expect.arrayContaining([['Found one.', { type: 'person', personId: marina.id }], ['I build.', { type: 'person', personId: ben.id }]]))
    expect(setPiRole).toHaveBeenCalledTimes(1)
  })
  it('can start fresh in a new session, only when hers is closed', async () => {
    const marina = await begin()
    inPi = [...inPi, pi.open('m2', news())]
    await look()
    expect((await choices('m2')).returning.find((p) => p.id === marina.id)!.obstacle!.reason).toMatch(/still has the session/)
    inPi = [pi.open('m2', news())]
    await look()
    expect((await choices('m2')).returning.filter((p) => p.id === marina.id)).toEqual([{ id: marina.id, name: 'Marina R News', role: 'researcher', obstacle: null }])
    expect((await call('POST', `/api/people/${marina.id}/sessions`, { sessionId: 'm2' })).statusCode).toBe(204)
    expect(of(marina.id)).toMatchObject({ status: 'idle' })
    expect(of(marina.id)).not.toHaveProperty('roleProblem')
    expect((await state()).running).toEqual([])
    expect((await call('POST', '/api/people/max/sessions', { sessionId: 'm2' })).statusCode).toBe(409)
  })
  it('changes her role only while it can be checked', async () => {
    const marina = await begin()
    const change = (role: string) => call('PATCH', `/api/people/${marina.id}`, { role })
    expect((await change('writer')).json()).toMatchObject({ obstacle: { reason: expect.stringMatching(/no instructions/) } })
    inPi = []
    await look()
    writeFileSync(join(root, '.claude/agents/writer.md'), '---\nname: writer\n---\nWrite.\n')
    expect((await change('writer')).json()).toMatchObject({ obstacle: { reason: expect.stringMatching(/offline/), ways: [{ steps: [{ command: expect.stringContaining('pi --session m1') }] }] } })
    inPi = [pi.open('m1', news())]
    await look()
    expect((await change('writer')).statusCode).toBe(200)
    // The user hasn't seen these instructions yet.
    expect(of(marina.id)).toMatchObject({ roleProblem: { reason: expect.stringMatching(/approved/) }, roleUpdate: { isFirst: true } })
    expect(setPiRole.mock.calls.map(([, role]) => role?.name)).not.toContain('writer')
    await use(marina.id, of(marina.id).roleUpdate!.print)
    expect(setPiRole).toHaveBeenLastCalledWith('m1', expect.objectContaining({ name: 'writer', tools: null }))
  })
  it('gives the role back when she is removed', async () => {
    const marina = await begin()
    await call('DELETE', `/api/people/${marina.id}`)
    await look()
    expect(setPiRole).toHaveBeenLastCalledWith('m1', null)
    expect((await add('m1')).json()).toMatchObject({ id: marina.id })
  })
  it('can take over a session that EverTower counted as the one of its folder', async () => {
    inPi = [pi.open('x1', root)]
    await look()
    expect(of('max')).toMatchObject({ status: 'idle' })
    const marina = (await add('x1')).json<Person>()
    expect([of('max').status, of(marina.id).status]).toEqual(['offline', 'idle'])
  })
})

it('says which roles have instructions', async () => {
  const { roles } = await state()
  expect(roles.find((r) => r.name === 'researcher')!.file).toBe(join(root, '.claude/agents/researcher.md'))
  // They come with EverTower, whose own folder isn't a project here.
  expect(roles.find((r) => r.name === 'security auditor')!.file).toMatch(/\.claude\/agents\/security-auditor\.md$/)
  expect(roles.find((r) => r.name === 'writer')!.file).toBeNull()
  expect(roles.find((r) => r.name === 'worker')).not.toHaveProperty('file')
})
