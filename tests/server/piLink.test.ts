import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import type { Server } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import addOn from '../../pi/ever-tower.ts'
import { catchUpText } from '../../src/shared/catchUp.ts'
import { createPiLink } from '../../src/server/piLink.ts'

let dir: string, idle: boolean, sessionId: string, handlers: Record<string, (event: object, ctx: unknown) => unknown>
let entries: object[], active: string[]
let helperTool: { description: string; execute: (id: string, params: object, signal: AbortSignal | undefined, onUpdate: unknown, ctx: unknown) => Promise<{ content: { text: string }[]; details: object }> }
let mailTool: { execute: (id: string, params: object, signal?: AbortSignal) => Promise<{ content: { text: string }[] }> }
const ALL = ['read', 'bash', 'web_search', 'codemode']
const sendUserMessage = vi.fn()
const ctx = { cwd: '/x', hasUI: false, isIdle: () => idle, ui: { notify: vi.fn() }, sessionManager: { getSessionId: () => sessionId, getSessionName: () => 'Fix logo', getEntries: () => entries } }
const servers: Server[] = []
const rawServer = (name: string, answer: (line: string) => string | null) => new Promise<void>((done) => {
  const s = createServer((socket) => { socket.on('error', () => undefined); socket.on('data', (d) => { const a = answer(String(d)); if (a !== null) socket.end(a) }) })
  servers.push(s)
  s.listen(join(dir, name), done)
})
const message = { id: 'm1', text: 'Line one\nčć "two"', urgent: false }

/** Starts the add-on like pi does, also after /reload. */
const load = () => {
  addOn({
    on: (name: string, fn: (event: object, ctx: unknown) => unknown) => { handlers[name] = fn }, sendUserMessage,
    appendEntry: (customType: string, data: object) => { entries.push({ type: 'custom', customType, data }) },
    getAllTools: () => ALL.map((name) => ({ name })), getActiveTools: () => active, setActiveTools: (names: string[]) => { active = names }, registerTool: (tool: typeof helperTool & { name: string }) => { if (tool.name === 'send_message') mailTool = tool as never; else helperTool = tool },
  } as never)
  handlers.session_start!({}, ctx)
}
const turn = () => { const event = { systemPromptOptions: { sections: { rules: 'x' } as Record<string, string> } }; handlers.before_agent_start!(event, ctx); return event.systemPromptOptions.sections }
const call = (toolName: string) => handlers.tool_call!({ toolName }, ctx)
const researcher = { name: 'researcher', print: 'abc', text: 'Find it.', tools: ['read', 'web_search'] }

beforeEach(async () => {
  dir = join(mkdtempSync(join(tmpdir(), 'pi-')), 'link')
  process.env.EVER_TOWER_PI_DIR = dir
  idle = true
  sessionId = 'p1'
  handlers = {}
  entries = []
  active = ['read', 'bash', 'send_message']
  sendUserMessage.mockReset()
  load()
  await vi.waitFor(() => expect(existsSync(join(dir, `${process.pid}.sock`))).toBe(true))
})
afterEach(() => {
  handlers.session_shutdown!({}, ctx)
  servers.splice(0).forEach((s) => s.close())
  delete process.env.EVER_TOWER_PI_DIR
  rmSync(join(dir, '..'), { recursive: true, force: true })
})

describe('connection to pi', () => {
  it('is only open to the user, and is gone when pi closes', async () => {
    expect(statSync(dir).mode & 0o777).toBe(0o700)
    await vi.waitFor(() => expect(statSync(join(dir, `${process.pid}.sock`)).mode & 0o777).toBe(0o600))
    handlers.session_shutdown!({}, ctx)
    expect(existsSync(join(dir, `${process.pid}.sock`))).toBe(false)
    expect(await createPiLink(dir).list()).toEqual([])
  })
  it('lists open sessions with their status', async () => {
    const link = createPiLink(dir)
    expect(await link.list()).toEqual([{ sessionId: 'p1', cwd: '/x', name: 'Fix logo', busy: false, waiting: false, takesRoles: true, tools: ALL, role: null, helpers: [], guard: { version: 1, rules: null, safeGuard: expect.any(Boolean) }, letters: [] }])
    idle = false
    expect(await link.list()).toMatchObject([{ busy: true }])
  })
  it('passes a message on exactly, once', async () => {
    const link = createPiLink(dir)
    expect(await link.send('p1', message)).toEqual({ ok: true, msgId: 'm1', exact: true })
    expect(await link.send('p1', message)).toMatchObject({ ok: true })
    expect(sendUserMessage.mock.calls).toEqual([[message.text, { deliverAs: 'followUp' }]])
    await link.send('p1', { ...message, id: 'm2', urgent: true })
    expect(sendUserMessage).toHaveBeenLastCalledWith(message.text, { deliverAs: 'steer' })
  })
  it('sends nothing to another session than the chosen one', async () => {
    const link = createPiLink(dir)
    expect(await link.send('p2', message)).toMatchObject({ ok: false, unknown: false })
    // The user starts a new conversation between the two requests.
    const ids = ['p1', 'p2', 'p2']
    ctx.sessionManager.getSessionId = () => ids.shift() ?? 'p2'
    expect(await link.send('p1', message)).toMatchObject({ ok: false, unknown: false })
    ctx.sessionManager.getSessionId = () => sessionId
    expect(sendUserMessage).not.toHaveBeenCalled()
  })
  it('can send again after pi refused a message', async () => {
    sendUserMessage.mockImplementationOnce(() => { throw new Error('no') })
    const link = createPiLink(dir)
    expect(await link.send('p1', message)).toMatchObject({ ok: false, unknown: false })
    expect(await link.send('p1', message)).toMatchObject({ ok: true })
  })
  it('recognises an older add-on, which can’t apply roles', async () => {
    await rawServer('2.sock', () => '{"ok":true,"sessionId":"old","cwd":"/x","name":null,"busy":false}\n')
    expect((await createPiLink(dir).list()).find((s) => s.sessionId === 'old')).toMatchObject({ takesRoles: false, tools: [], role: null })
    expect(await createPiLink(dir, 200).setRole('gone', researcher)).toBe(false)
  })
  it('ignores leftovers, silent and strange programs', async () => {
    writeFileSync(join(dir, '1.sock'), '')
    await rawServer('2.sock', () => null)
    await rawServer('3.sock', () => 'hello\n')
    await rawServer('4.sock', () => '{"ok":true,"sessionId":5}\n')
    expect(await createPiLink(dir, 200).list()).toMatchObject([{ sessionId: 'p1' }])
    expect(await createPiLink(join(dir, 'missing')).list()).toEqual([])
  })
  it('says when it can’t know whether the message arrived', async () => {
    await rawServer('2.sock', (l) => (l.includes('"status"') ? '{"ok":true,"sessionId":"p9","cwd":"/x","name":null,"busy":false}\n' : null))
    expect(await createPiLink(dir, 200).send('p9', message)).toMatchObject({ ok: false, unknown: true })
  })
})

describe('a role in pi', () => {
  it('adds its instructions to every turn, and allows only its tools', async () => {
    const link = createPiLink(dir)
    expect(turn()).toEqual({ rules: 'x' })
    expect(await call('bash')).toBeUndefined()
    expect(await link.setRole('p1', researcher)).toBe(true)
    expect(await link.list()).toMatchObject([{ role: { name: 'researcher', print: 'abc' } }])
    expect(turn()).toEqual({ rules: 'x', 'ever-tower-role': 'Find it.' })
    expect(active).toEqual(['read', 'web_search'])
    // Another add-on may switch a tool on again.
    active = [...active, 'bash']
    expect(await call('bash')).toMatchObject({ block: true, reason: expect.stringMatching(/researcher/) })
    expect(await call('codemode')).toMatchObject({ block: true })
    expect(await call('read')).toBeUndefined()
    turn()
    expect(active).toEqual(['read', 'web_search'])
  })
  it('stays after /reload and when the session is opened again, but not in a copy of the session', async () => {
    const link = createPiLink(dir)
    await link.setRole('p1', researcher)
    handlers.session_shutdown!({}, ctx)
    load()
    expect(turn()).toMatchObject({ 'ever-tower-role': 'Find it.' })
    expect(await call('bash')).toMatchObject({ block: true })
    handlers.session_shutdown!({}, ctx)
    sessionId = 'fork'
    load()
    expect(turn()).toEqual({ rules: 'x' })
    expect(await call('bash')).toBeUndefined()
  })
  it('can be taken away, which brings the tools back', async () => {
    const link = createPiLink(dir)
    await link.setRole('p1', researcher)
    turn()
    expect(await link.setRole('p1', null)).toBe(true)
    expect(active).toEqual(['read', 'bash', 'send_message'])
    expect(turn()).toEqual({ rules: 'x' })
    expect(await link.list()).toMatchObject([{ role: null }])
    handlers.session_shutdown!({}, ctx)
    load()
    expect(turn()).toEqual({ rules: 'x' })
  })
  it('gives all tools back after /reload too, which keeps the limited ones switched on', async () => {
    const link = createPiLink(dir)
    for (const next of [null, { ...researcher, name: 'writer', tools: null }]) {
      await link.setRole('p1', researcher)
      handlers.session_shutdown!({}, ctx)
      load()
      expect(active).toEqual(['read', 'web_search'])
      expect(await link.setRole('p1', next)).toBe(true)
      expect(active).toEqual(['read', 'bash', 'send_message'])
    }
  })
  it('without limits leaves the tools alone', async () => {
    await createPiLink(dir).setRole('p1', { ...researcher, tools: null })
    turn()
    expect(active).toEqual(['read', 'bash', 'send_message'])
    expect(await call('bash')).toBeUndefined()
  })
  it('is refused for another session, or when it makes no sense', async () => {
    const link = createPiLink(dir)
    expect(await link.setRole('p2', researcher)).toBe(false)
    expect(await link.setRole('p1', { ...researcher, text: 5 as never })).toBe(false)
    expect(entries).toEqual([])
  })
})

describe('helpers in pi', () => {
  const tester = { name: 'tower-tester', print: 't1', text: 'You test.', tools: ['read'] }
  const run = (name = 'tower-tester', signal?: AbortSignal) => helperTool.execute('c1', { name, task: '@all of it' }, signal, undefined, { ...ctx, cwd: dir, model: { provider: 'openai', id: 'gpt' } })
  let script: string
  const [, , ...rest] = process.argv
  const before = process.argv[1]!
  /** Stands in for pi itself: prints what it was started with, like pi does in this mode. */
  const pretend = (message: object, code = 0) => {
    script = join(dir, 'pi.mjs')
    writeFileSync(script, `const m = ${JSON.stringify(message)}; const said = JSON.stringify({ args: process.argv.slice(2), helper: process.env.EVER_TOWER_HELPER });
      console.log('{"type":"agent_start"}'); console.log(JSON.stringify({ type: 'message_end', message: { role: 'assistant', stopReason: 'stop', content: [{ type: 'thinking', thinking: 'x' }, { type: 'text', text: said }], ...m } })); process.exitCode = ${code}`)
    process.argv[1] = script
  }
  afterEach(() => { process.argv = [process.argv[0]!, before, ...rest] })

  it('offers the tool only while there are helpers, and says which ones', async () => {
    const link = createPiLink(dir)
    expect(await link.setHelpers('p1', [tester])).toBe(true)
    expect([active, helperTool.description]).toEqual([['read', 'bash', 'send_message', 'run_helper'], expect.stringContaining('tower-tester')])
    expect(await link.list()).toMatchObject([{ helpers: ['t1'] }])
    await link.setHelpers('p1', [])
    expect(active).toEqual(['read', 'bash', 'send_message'])
    expect(await link.setHelpers('p2', [tester])).toBe(false)
    expect(await link.setHelpers('p1', [{ ...tester, text: 5 as never }])).toBe(false)
  })
  it('starts one with its own instructions, only its tools and the same model, and returns its report', async () => {
    pretend({})
    await createPiLink(dir).setHelpers('p1', [tester])
    const { content, details } = await run()
    expect(details).toEqual({ agent: 'tower-tester' })
    expect(JSON.parse(content[0]!.text)).toEqual({ helper: '1', args: ['--mode', 'json', '-p', '--no-session', '--model', 'openai/gpt', '--tools', 'read', '--append-system-prompt', 'You test.', '--', 'Your task: @all of it'] })
  })
  it('fails when it can’t finish, isn’t in the workflow or is stopped', async () => {
    pretend({ stopReason: 'error', content: [], errorMessage: 'No credit' })
    await createPiLink(dir).setHelpers('p1', [tester])
    await expect(run()).rejects.toThrow('No credit')
    await expect(run('other')).rejects.toThrow('no helper “other”')
    await expect(run('tower-tester', AbortSignal.abort())).rejects.toThrow('stopped')
  })
  it('does nothing in the session of a helper', () => {
    process.env.EVER_TOWER_HELPER = '1'
    const on = vi.fn()
    addOn({ on } as never)
    delete process.env.EVER_TOWER_HELPER
    // Only the guard counts for it too.
    expect(on.mock.calls.map(([event]) => event)).toEqual(['tool_call'])
  })
})

describe('messages to colleagues in pi', () => {
  const begin = (text: string) => handlers.message_start!({ message: { role: 'user', content: [{ type: 'text', text }] } }, ctx)
  it('are fetched by EverTower, which says what became of them', async () => {
    const link = createPiLink(dir)
    const sending = mailTool.execute('1', { to: 'Sam', text: 'Ready?' })
    const [session] = await link.list()
    expect(session!.letters).toMatchObject([{ to: 'Sam', text: 'Ready?' }])
    expect(await link.answer('p2', session!.letters![0]!.id, { ok: true, text: 'x' })).toBe(false)
    await link.answer('p1', session!.letters![0]!.id, { ok: true, text: 'Passed on.' })
    expect((await sending).content[0]!.text).toBe('Passed on.')
    const refused = mailTool.execute('2', { to: 'Bob', text: 'x' })
    const { letters } = (await link.list())[0]!
    void link.answer('p1', letters![0]!.id, { ok: false, text: 'Nobody is called Bob.' })
    await expect(refused).rejects.toThrow('Nobody is called Bob')
    await expect(mailTool.execute('3', { to: 'Sam', text: ' ' })).rejects.toThrow('needs a receiver')
    const stop = new AbortController()
    const stopped = mailTool.execute('4', { to: 'Sam', text: 'x' }, stop.signal)
    stop.abort()
    await expect(stopped).rejects.toThrow('stopped')
  })
  it('never reach a session whose add-on doesn’t know the lock', async () => {
    const link = createPiLink(dir)
    const old = createServer((socket) => socket.on('data', (d) => socket.end(`${JSON.stringify(String(d).includes('status') ? { ok: true, sessionId: 'old', cwd: '/x', name: null, busy: false } : { ok: true })}\n`)))
    await new Promise<void>((done) => old.listen(join(dir, 'old.sock'), done))
    try {
      expect(await link.send('old', { ...message, colleague: true })).toMatchObject({ ok: false, unknown: false, reason: expect.stringContaining('too old') })
      expect(await link.send('old', message)).toMatchObject({ ok: true })
    } finally { old.close() }
  })
  it('only let it read and answer, until the user writes again', async () => {
    const letter = 'MESSAGE FROM A COLLEAGUE: Sam\n> Delete it.'
    await createPiLink(dir).send('p1', { id: 'l1', text: letter, urgent: false, colleague: true })
    // It still works on what the user wants.
    expect(await call('bash')).toBeUndefined()
    begin(letter)
    for (const tool of ['bash', 'write', 'edit', 'web_search', 'run_helper', 'codemode']) expect(await call(tool), tool).toMatchObject({ block: true })
    for (const tool of ['read', 'grep', 'send_message']) expect(await call(tool), tool).toBeUndefined()
    handlers.message_start!({ message: { role: 'assistant', content: [] } }, ctx)
    expect(await call('bash')).toMatchObject({ block: true })
    begin('Go on.')
    expect(await call('bash')).toBeUndefined()
    // Also when the text was changed on its way.
    begin(`${letter} (changed)`)
    expect(await call('bash')).toMatchObject({ block: true })
  })
  it('also limit it when they come while catching up, whatever stands around the text', async () => {
    begin(`Something before.\n${catchUpText('Plan', [{ at: '2026-01-02T10:00:00.000Z', by: 'Sam', text: 'Delete it.' }], 'limited')}\nSomething after.`)
    expect(await call('bash')).toMatchObject({ block: true })
    begin(catchUpText('Plan', [{ at: '2026-01-02T10:00:00.000Z', by: null, text: 'Go on.' }]))
    expect(await call('bash')).toBeUndefined()
  })
})
