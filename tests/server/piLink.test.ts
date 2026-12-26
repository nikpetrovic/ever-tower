import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import type { Server } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import addOn from '../../pi/ever-tower.ts'
import { createPiLink } from '../../src/server/piLink.ts'

let dir: string, idle: boolean, sessionId: string, handlers: Record<string, (event: object, ctx: unknown) => unknown>
let entries: object[], active: string[]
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
    getAllTools: () => ALL.map((name) => ({ name })), getActiveTools: () => active, setActiveTools: (names: string[]) => { active = names },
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
  active = ['read', 'bash']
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
    expect(await link.list()).toEqual([{ sessionId: 'p1', cwd: '/x', name: 'Fix logo', busy: false, takesRoles: true, tools: ALL, role: null }])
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
    expect(call('bash')).toBeUndefined()
    expect(await link.setRole('p1', researcher)).toBe(true)
    expect(await link.list()).toMatchObject([{ role: { name: 'researcher', print: 'abc' } }])
    expect(turn()).toEqual({ rules: 'x', 'ever-tower-role': 'Find it.' })
    expect(active).toEqual(['read', 'web_search'])
    // Another add-on may switch a tool on again.
    active = [...active, 'bash']
    expect(call('bash')).toMatchObject({ block: true, reason: expect.stringMatching(/researcher/) })
    expect(call('codemode')).toMatchObject({ block: true })
    expect(call('read')).toBeUndefined()
    turn()
    expect(active).toEqual(['read', 'web_search'])
  })
  it('stays after /reload and when the session is opened again, but not in a copy of the session', async () => {
    const link = createPiLink(dir)
    await link.setRole('p1', researcher)
    handlers.session_shutdown!({}, ctx)
    load()
    expect(turn()).toMatchObject({ 'ever-tower-role': 'Find it.' })
    expect(call('bash')).toMatchObject({ block: true })
    handlers.session_shutdown!({}, ctx)
    sessionId = 'fork'
    load()
    expect(turn()).toEqual({ rules: 'x' })
    expect(call('bash')).toBeUndefined()
  })
  it('can be taken away, which brings the tools back', async () => {
    const link = createPiLink(dir)
    await link.setRole('p1', researcher)
    turn()
    expect(await link.setRole('p1', null)).toBe(true)
    expect(active).toEqual(['read', 'bash'])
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
      expect(active).toEqual(['read', 'bash'])
    }
  })
  it('without limits leaves the tools alone', async () => {
    await createPiLink(dir).setRole('p1', { ...researcher, tools: null })
    turn()
    expect(active).toEqual(['read', 'bash'])
    expect(call('bash')).toBeUndefined()
  })
  it('is refused for another session, or when it makes no sense', async () => {
    const link = createPiLink(dir)
    expect(await link.setRole('p2', researcher)).toBe(false)
    expect(await link.setRole('p1', { ...researcher, text: 5 as never })).toBe(false)
    expect(entries).toEqual([])
  })
})
