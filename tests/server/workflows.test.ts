import { randomUUID } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { parseCopilotLines } from '../../src/server/copilot.ts'
import { buildServer } from '../../src/server/http.ts'
import { introductionFor } from '../../src/server/introduction.ts'
import { createOutbox } from '../../src/server/outbox.ts'
import { parsePiLines } from '../../src/server/pi.ts'
import { openStore } from '../../src/server/store.ts'
import type { Store } from '../../src/server/store.ts'
import { parseLine } from '../../src/server/transcript.ts'
import { createWorkflows } from '../../src/server/workflows.ts'
import type { Helper } from '../../src/server/workflows.ts'
import type { PersonState } from '../../src/shared/types.ts'
import type { Step, When, Workflow } from '../../src/shared/workflows.ts'
import { testConfig } from '../config.ts'

const NOON = '2026-12-30T12:00:00'
const at = (time: string) => new Date(`2026-12-30T${time}:00`).toISOString()
const step = (role: string, when: When = { every: 1 }, o: Partial<Step> = {}): Step => ({ id: randomUUID(), role, task: `Do ${role}.`, when, then: 'worker', ...o })
const flow = (steps: Step[], o: Partial<Workflow> = {}): Workflow => ({ id: randomUUID(), repo: 'ever-news', name: 'Software', isDefault: true, steps, ...o })
const helper = (agent: string): Helper => ({ agent, obstacle: null, path: `/agents/${agent}.md`, tools: ['Read'], print: `print of ${agent}${edited}`, text: 'Do it.' })
let edited = ''
let store: Store, broken: string[], app: ReturnType<typeof buildServer>
const helperFor = (_repo: string, role: string): Helper => (broken.includes(role) ? { agent: null, obstacle: { reason: 'Needs the setup.', ways: [] }, path: null, tools: null, print: null, text: null } : helper(`tower-${role}`))
const workflows = () => createWorkflows({ store, helperFor, now: () => new Date(NOON) })
const save = (w: Workflow, when = at('00:00')) => { store.saveWorkflow(w, when); return w }
const sam = () => store.people().find((p) => p.id === 'news-worker')!
const cwd = () => testConfig.repos.find((r) => r.name === 'ever-news')!.path
const run = (agent: string, time: string, session = 's1') => store.addHelperRun({ id: randomUUID(), sessionId: session, at: at(time), agent })
const task = (from: string, to: string, session = 's1') => { store.addChange({ sessionId: session, at: at(from) }); store.addClosing({ recordId: randomUUID(), sessionId: session, at: at(to), text: 'Done' }) }

beforeEach(() => {
  store = openStore(':memory:', testConfig)
  broken = []
  edited = ''
  store.addSession('s1', { cwd: cwd() })
  app = buildServer({ config: { ...testConfig, dataDir: mkdtempSync(join(tmpdir(), 'flow-')) }, store, collector: { helperFor, states: () => [], running: () => [], rolesWithFiles: () => store.roles(), items: () => [], warnings: () => [], subscribe: () => () => {} }, outbox: {}, workflows: workflows() } as never)
})

describe('what is due', () => {
  it('is nothing in a project without a workflow, and for anyone but the worker', () => {
    expect([workflows().textFor(sam()), workflows().dueFor(sam())]).toEqual([undefined, undefined])
    save(flow([step('worker'), step('tester')]))
    const nora = store.people().find((p) => p.id === 'news-liaison')!
    expect([workflows().textFor(nora), workflows().dueFor(nora)]).toEqual([undefined, undefined])
    expect(workflows().dueFor(store.people().find((p) => p.role === 'worker' && p.repo !== 'ever-news')!)).toBeUndefined()
  })
  it('is every helper for each task, with its number', () => {
    save(flow([step('worker'), step('tester'), step('reviewer', 'asked')]))
    expect(workflows().dueFor(sam())).toBe('EverTower: due in the workflow “Software”, if this is a task: step 1 (you) and step 2 (tester).')
  })
  it('is one a day until it has run today', () => {
    save(flow([step('worker'), step('security auditor', 'daily')]))
    expect(workflows().dueFor(sam())).toContain('step 2')
    store.addHelperRun({ id: 'old', sessionId: 's1', at: '2026-12-29T10:00:00.000Z', agent: 'tower-security auditor' })
    expect(workflows().dueFor(sam())).toContain('step 2')
    run('tower-security auditor', '09:00')
    expect(workflows().dueFor(sam())).toBeUndefined()
  })
  it('is one after a few tasks, without the task it ran in', () => {
    save(flow([step('worker'), step('reviewer', { every: 3 })]), at('01:00'))
    const due = () => workflows().dueFor(sam()) !== undefined
    task('00:10', '00:20') // before the workflow
    expect(due()).toBe(false)
    task('02:00', '02:10'); task('03:00', '03:10')
    expect(due()).toBe(true)
    store.addChange({ sessionId: 's1', at: at('04:00') })
    run('tower-reviewer', '04:05')
    expect(due()).toBe(false)
    store.addClosing({ recordId: 'x', sessionId: 's1', at: at('04:10'), text: 'Done' })
    task('05:00', '05:10')
    store.addClosing({ recordId: 'y', sessionId: 's1', at: at('05:20'), text: 'Only an answer' })
    expect(due()).toBe(false)
    task('06:00', '06:10')
    expect(due()).toBe(true)
  })
  it('counts a task that only a helper has worked on', () => {
    save(flow([step('writer'), step('reviewer', { every: 2 })]), at('01:00'))
    run('tower-writer', '02:00')
    store.addClosing({ recordId: 'x', sessionId: 's1', at: at('02:10'), text: 'Written' })
    expect(workflows().dueFor(sam())).toContain('step 2 (reviewer)')
  })
  it('counts only the sessions of the project', () => {
    save(flow([step('worker'), step('reviewer', 'daily')]))
    store.addSession('other', { cwd: testConfig.repos.find((r) => r.name !== 'ever-news')!.path })
    run('tower-reviewer', '09:00', 'other')
    expect(workflows().dueFor(sam())).toContain('step 2')
    expect(workflows().list()[0]!.steps[1]).toMatchObject({ last: null, isDue: true, agent: 'tower-reviewer', file: '/agents/tower-reviewer.md' })
  })
  it('leaves out a helper that can’t be started, and tells the worker to say so', () => {
    save(flow([step('worker'), step('tester')]))
    broken = ['tester']
    expect(workflows().dueFor(sam())).toBeUndefined()
    expect(workflows().textFor(sam())).toContain('2. tester, which can’t be started at the moment: skip it and tell me')
    expect(workflows().list()[0]!.steps[1]!.obstacle!.reason).toBe('Needs the setup.')
  })
})

describe('what the worker is told', () => {
  it('has the steps of every workflow, how to start each helper, and the rules', () => {
    save(flow([step('researcher', { every: 1 }, { task: 'Find jobs.', then: 'next' }), step('worker', { every: 1 }, { task: 'Make a page.' }), step('reviewer', { every: 4 }, { then: 'you' })]))
    save(flow([step('writer')], { name: 'Report', isDefault: false }))
    const text = introductionFor(sam(), store.people(), undefined, undefined, workflows().textFor(sam()))
    expect(text).toContain('Workflow “Software”, which counts when I say nothing:\n1. researcher, the subagent “tower-researcher”. Find jobs. (Every task. Goes to the next step)\n2. you. Make a page. (Every task)\n3. reviewer, the subagent “tower-reviewer”. Do reviewer. (Every 4 tasks. Comes to me first)')
    expect(text).toContain('Workflow “Report”, only when I name it:')
    expect(text).toContain('“only the tester”')
  })
  it('says where an auditor’s report belongs', () => {
    save(flow([step('worker'), step('security auditor', 'daily')]))
    expect(createWorkflows({ store, helperFor, reportsDir: '/data/audits' }).textFor(sam())).toContain('Do security auditor. Tell it that the folder for its reports is /data/audits/ever-news. (Once a day')
  })
  it('comes with a message: the workflow once, and what is due each time, but not when it is urgent', async () => {
    save(flow([step('worker'), step('tester')]))
    const sent: string[] = []
    const states = (): PersonState[] => [{ personId: 'news-worker', status: 'idle', sessions: ['sam'], consoles: [{ name: 'sam', status: 'idle', attachId: null, sessionId: 's1' }] }]
    const outbox = createOutbox({ store, workflows: workflows(), courier: async (_to, text) => { sent.push(text); return { ok: true, msgId: `m${sent.length}`, exact: true } }, states, onChange: () => {} })
    const send = (o = {}) => outbox.send({ id: randomUUID(), to: [{ personId: 'news-worker', session: 'sam' }], text: 'Add a button', urgent: false, answers: null, ...o })
    await send(); await send(); await send({ urgent: true })
    expect(sent[0]).toMatch(/^Add a button\n\nEverTower: due in the workflow “Software”[^\n]*\n\n---\n[\s\S]*Workflow “Software”/)
    expect(sent[1]).toBe('Add a button\n\nEverTower: due in the workflow “Software”, if this is a task: step 1 (you) and step 2 (tester).')
    expect(sent[2]).not.toContain('workflow')
  })
})

describe('what the sessions say', () => {
  const line = (content: object[], type = 'assistant', more = {}) => JSON.stringify({ type, sessionId: 's1', uuid: randomUUID(), timestamp: at('10:00'), cwd: cwd(), message: { content }, ...more })
  it('in Claude Code: which helper was started, and that files were changed', () => {
    const { events } = parseLine(line([{ type: 'tool_use', id: 't1', name: 'Agent', input: { subagent_type: 'tower-tester', name: 'tt' } }, { type: 'tool_use', id: 't2', name: 'Edit', input: { file_path: '/x' } }, { type: 'tool_use', id: 't3', name: 'Read', input: {} }]))
    expect(events).toContainEqual({ type: 'helper', sessionId: 's1', id: 't1', at: at('10:00'), agent: 'tower-tester' })
    expect(events).toContainEqual({ type: 'subagent', sessionId: 's1', ids: ['tt'] })
    expect(events.filter((e) => e.type === 'change')).toHaveLength(1)
  })
  it('in Copilot: which helper has finished, and the agent’s own changes only', () => {
    const event = (type: string, data: object, more = {}) => JSON.stringify({ type, id: randomUUID(), timestamp: at('10:00'), data, ...more })
    const { events, problems } = parseCopilotLines([
      event('subagent.started', { toolCallId: 'c1', agentName: 'tower-tester' }), event('subagent.completed', { toolCallId: 'c1', agentName: 'tower-tester' }),
      event('tool.execution_start', { toolName: 'apply_patch' }), event('tool.execution_start', { toolName: 'apply_patch' }, { agentId: 'h1' }), event('tool.execution_start', { toolName: 'view' }),
    ], 's1', 'max')
    expect(problems).toBe(0)
    expect(events).toEqual([{ type: 'helper', sessionId: 's1', id: 'c1', at: at('10:00'), agent: 'tower-tester' }, { type: 'change', sessionId: 's1', at: at('10:00') }])
  })
  it('in pi: which helper has finished, and that files were changed', () => {
    const message = (m: object) => JSON.stringify({ type: 'message', id: randomUUID(), timestamp: at('10:00'), message: m })
    const result = (o: object) => message({ role: 'toolResult', toolCallId: 'p1', toolName: 'run_helper', content: [], details: { agent: 'tower-tester' }, isError: false, ...o })
    const { events } = parsePiLines([result({}), result({ isError: true }), result({ toolName: 'bash' }), message({ role: 'assistant', stopReason: 'toolUse', content: [{ type: 'text', text: 'Now I change it.' }, { type: 'toolCall', name: 'edit' }] }), message({ role: 'assistant', stopReason: 'toolUse', content: [{ type: 'toolCall', name: 'read' }] })], 's1', 'max')
    expect(events).toEqual([{ type: 'helper', sessionId: 's1', id: 'p1', at: at('10:00'), agent: 'tower-tester' }, { type: 'change', sessionId: 's1', at: at('10:00') }])
  })
  it('forgets a helper that couldn’t be started', () => {
    run('tower-tester', '09:00')
    store.addHelperRun({ id: 'bad', sessionId: 's1', at: at('10:00'), agent: 'tower-tester' })
    store.dropHelperRun('bad')
    expect(store.helperRuns('tower-tester')).toHaveLength(1)
  })
})

describe('changing workflows', () => {
  const call = (method: 'PUT' | 'DELETE' | 'GET' | 'PATCH', url: string, payload?: object) => app.inject({ method, url, payload, headers: { host: 'localhost:4317' } })
  const put = ({ id, ...body }: Workflow) => call('PUT', `/api/workflows/${id}`, body)
  it('saves, changes and deletes one, and each project keeps one default', async () => {
    const [a, b] = [flow([step('worker')], { isDefault: false }), flow([step('worker'), step('tester')], { name: 'Report' })]
    expect((await put(a)).statusCode).toBe(204)
    expect(store.workflows()).toMatchObject([{ name: 'Software', isDefault: true }])
    await put(b)
    expect(store.workflows().map((w) => w.isDefault)).toEqual([false, true])
    expect((await call('GET', '/api/state')).json()).toMatchObject({ workflows: [{ id: a.id }, { id: b.id, steps: [{}, { role: 'tester', isDue: true }] }] })
    await call('DELETE', `/api/workflows/${b.id}`)
    expect(store.workflows()).toMatchObject([{ id: a.id, isDefault: true }])
  })
  it.each([
    ['another project', { repo: 'none' }, /Unknown project/], ['no steps', { steps: [] }, /at least one step/], ['a liaison', { steps: [step('liaison')] }, /can’t be a helper/],
    ['an unknown role', { steps: [step('pilot')] }, /no longer exists/], ['too many tasks', { steps: [step('tester', { every: 99 })] }, /at most 50/], ['no task', { steps: [step('tester', 'daily', { task: ' ' })] }, /what is done/],
  ])('refuses %s', async (_, change, reason) => {
    const reply = await put(flow([step('worker')], change))
    expect([reply.statusCode >= 400, reply.json<{ message: string }>().message]).toEqual([true, expect.stringMatching(reason)])
    expect(store.workflows()).toEqual([])
  })
  it('refuses a name that is taken in the project, but not in another one', async () => {
    await put(flow([step('worker')]))
    expect((await put(flow([step('worker')], { name: 'software' }))).statusCode).toBe(409)
    expect((await put(flow([step('worker')], { repo: 'ever-admin' }))).statusCode).toBe(204)
  })
  it('doesn’t add a helper that wouldn’t work, but keeps one that worked before', async () => {
    broken = ['tester']
    expect((await put(flow([step('worker'), step('tester')]))).json()).toEqual({ message: 'Needs the setup.' })
    broken = []
    const w = flow([step('worker'), step('tester')])
    await put(w)
    broken = ['tester']
    expect((await put({ ...w, name: 'New name' })).statusCode).toBe(204)
  })
  it('accepts only instructions that the page has shown, and keeps the earlier ones otherwise', async () => {
    const w = flow([step('worker'), step('tester', { every: 1 }, { print: 'print of tower-tester' })])
    const print = () => store.workflows()[0]!.steps[1]!.print
    await put(w)
    edited = ' 2'
    expect((await put({ ...w, name: 'New name' })).statusCode).toBe(204)
    expect(print()).toBe('print of tower-tester')
    const withPrint = (p: string) => ({ ...w, steps: [w.steps[0]!, { ...w.steps[1]!, print: p }] })
    expect((await put(withPrint('made up'))).json()).toMatchObject({ message: expect.stringMatching(/just changed/) })
    expect((await put(withPrint('print of tower-tester 2'))).statusCode).toBe(204)
    expect(print()).toBe('print of tower-tester 2')
  })
  it('says which roles can be helpers in a project', async () => {
    broken = ['writer']
    const roles = (await call('GET', '/api/workflows/helpers?project=ever-news')).json<{ name: string; obstacle: object | null }[]>()
    expect(roles.map((r) => r.name)).not.toContain('worker')
    expect(roles.map((r) => r.name)).not.toContain('liaison')
    expect(roles.filter((r) => r.obstacle).map((r) => r.name)).toEqual(['writer'])
    expect((await call('GET', '/api/workflows/helpers?project=none')).statusCode).toBe(404)
  })
  it('follows a role that gets another name, and keeps one from being deleted', async () => {
    const w = flow([step('worker'), step('writer')])
    await put(w)
    const role = store.roles().find((r) => r.name === 'writer')!
    expect((await call('DELETE', `/api/roles/${role.id}`)).json()).toMatchObject({ message: 'Still used in “Software” of ever-news' })
    store.saveRole({ ...role, name: 'author' })
    expect(store.workflows()[0]!.steps.map((s) => s.role)).toEqual(['worker', 'author'])
  })
})
