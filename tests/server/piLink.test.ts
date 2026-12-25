import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import type { Server } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import addOn from '../../pi/ever-tower.ts'
import { createPiLink } from '../../src/server/piLink.ts'

let dir: string, idle: boolean, sessionId: string, handlers: Record<string, (event: object, ctx: unknown) => void>
const sendUserMessage = vi.fn()
const ctx = { cwd: '/x', hasUI: false, isIdle: () => idle, ui: { notify: vi.fn() }, sessionManager: { getSessionId: () => sessionId, getSessionName: () => 'Fix logo' } }
const servers: Server[] = []
const rawServer = (name: string, answer: (line: string) => string | null) => new Promise<void>((done) => {
  const s = createServer((socket) => { socket.on('error', () => undefined); socket.on('data', (d) => { const a = answer(String(d)); if (a !== null) socket.end(a) }) })
  servers.push(s)
  s.listen(join(dir, name), done)
})
const message = { id: 'm1', text: 'Line one\nčć "two"', urgent: false }

beforeEach(async () => {
  dir = join(mkdtempSync(join(tmpdir(), 'pi-')), 'link')
  process.env.EVER_TOWER_PI_DIR = dir
  idle = true
  sessionId = 'p1'
  handlers = {}
  sendUserMessage.mockReset()
  addOn({ on: (name: string, fn: (event: object, ctx: unknown) => void) => { handlers[name] = fn }, sendUserMessage } as never)
  handlers.session_start!({}, ctx)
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
    expect(await link.list()).toEqual([{ sessionId: 'p1', cwd: '/x', name: 'Fix logo', busy: false }])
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
