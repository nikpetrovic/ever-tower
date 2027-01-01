import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createPiLink } from '../../src/server/piLink.ts'

let dir: string, child: ChildProcess, output: string
const ask = (id: number, method: string, params: object = {}) => child.stdin!.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
const reply = (id: number) => vi.waitFor(() => { const r = output.split('\n').filter(Boolean).map((l) => JSON.parse(l)).find((m) => m.id === id); expect(r).toBeDefined(); return r }, 4000)
const start = (env: Record<string, string>) => {
  output = ''
  child = spawn(process.execPath, [resolve(import.meta.dirname, '../../claude/server.mjs')], { env: { HOME: dir, EVER_TOWER_CLAUDE_DIR: join(dir, 'link'), ...env } })
  child.stdout!.setEncoding('utf8').on('data', (part: string) => { output += part })
}
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'mcp-')) })
afterEach(() => { child.kill(); rmSync(dir, { recursive: true, force: true }) })

it('hands a message to EverTower and tells the agent what became of it', async () => {
  start({ CLAUDE_CODE_SESSION_ID: 'sw' })
  const link = createPiLink(join(dir, 'link'), undefined, 'claude')
  ask(1, 'initialize', { protocolVersion: '2025-06-18' })
  expect((await reply(1)).result).toMatchObject({ protocolVersion: '2025-06-18', serverInfo: { name: 'ever-tower' } })
  ask(2, 'tools/list')
  expect((await reply(2)).result.tools.map((t: { name: string }) => t.name)).toEqual(['send_message'])
  ask(3, 'tools/call', { name: 'send_message', arguments: { to: 'Max', text: 'Hi\nthere' } })
  const [session] = await vi.waitFor(async () => { const all = await link.list(); expect(all[0]?.letters).toHaveLength(1); return all })
  expect(session).toMatchObject({ sessionId: 'sw', parent: process.pid, letters: [{ to: 'Max', text: 'Hi\nthere' }] })
  expect(statSync(join(dir, 'link')).mode & 0o777).toBe(0o700)
  expect(await link.answer('sw', session!.letters![0]!.id, { ok: false, text: 'Not sent: paused.' })).toBe(true)
  expect((await reply(3)).result).toEqual({ content: [{ type: 'text', text: 'Not sent: paused.' }], isError: true })
  expect((await link.list())[0]!.letters).toEqual([])
  ask(4, 'tools/call', { name: 'send_message', arguments: { to: 'Max' } })
  expect((await reply(4)).result.isError).toBe(true)
  ask(5, 'nonsense')
  expect((await reply(5)).error.code).toBe(-32601)
  child.stdin!.end()
  await vi.waitFor(() => expect(readdirSync(join(dir, 'link'))).toEqual([]))
})
it('says so when EverTower isn’t running', async () => {
  start({ CLAUDE_CODE_SESSION_ID: 'sw', EVER_TOWER_PATIENCE_MS: '50' })
  ask(1, 'tools/call', { name: 'send_message', arguments: { to: 'Max', text: 'Hi' } })
  expect((await reply(1)).result.content[0].text).toContain('EverTower isn’t running')
})
it('offers nothing without a session', async () => {
  start({})
  ask(1, 'tools/list')
  expect((await reply(1)).result.tools).toEqual([])
})
