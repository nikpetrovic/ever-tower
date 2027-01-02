import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createCollector } from '../../src/server/collector.ts'
import type { Config } from '../../src/server/config.ts'
import type { Courier } from '../../src/server/courier.ts'
import { buildServer } from '../../src/server/http.ts'
import { createOutbox } from '../../src/server/outbox.ts'
import { openStore } from '../../src/server/store.ts'
import type { Suggester } from '../../src/server/suggest.ts'
import type { TowerEvent, TowerState } from '../../src/shared/types.ts'
import { testConfig } from '../config.ts'
import * as fx from '../fixtures.ts'

let courier: ReturnType<typeof vi.fn<Courier>>
let suggester: ReturnType<typeof vi.fn<Suggester>>
let paused = false
let root: string, config: Config, app: ReturnType<typeof buildServer>, collector: ReturnType<typeof createCollector>
const host = 'localhost:4317'
const call = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'PUT', url: string, payload?: object | Buffer, headers = {}) =>
  app.inject({ method, url, payload, headers: { host, ...headers } })
const state = async () => (await call('GET', '/api/state')).json<TowerState>()
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20)])

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'tower-'))
  config = { ...testConfig, claudeDir: join(root, '.claude'), dataDir: join(root, 'data'), repos: testConfig.repos.map((r) => ({ ...r, path: join(root, r.name) })) }
  mkdirSync(join(root, '.claude/projects'), { recursive: true })
  mkdirSync(join(root, '.claude/agents'))
  for (const name of ['ever-news-liaison', 'ever-admin-liaison']) writeFileSync(join(root, `.claude/agents/${name}.md`), fx.agentFile(name))
  const store = openStore(join(config.dataDir, 'tower.db'), config)
  collector = createCollector({ config, store, listAgents: async () => JSON.stringify([{ sessionId: 'nl', name: 'ever-news-liaison', pid: 1, status: 'idle' }]) })
  courier = vi.fn(async () => ({ ok: true, msgId: 'm1', exact: true }))
  const outbox = createOutbox({ store, courier, states: collector.states, onChange: collector.outgoingChanged })
  suggester = vi.fn<Suggester>(async () => 'Use blue.')
  app = buildServer({ config, store, collector, outbox, suggester, post: { state: () => ({ paused, limited: [], cant: {} }), pause: (next) => { paused = next }, subscribe: () => () => {}, passReply: () => 'Nobody is addressed' } })
})
afterEach(() => app.close())

describe('server', () => {
  it('returns the state', async () => {
    const s = await state()
    expect(s.people).toHaveLength(4)
    expect(s).toMatchObject({ items: [], warnings: [], conversations: { length: 5 }, states: { length: 4 } })
  })
  it('passes a reply on only when there is one, and says why it can’t', async () => {
    expect((await call('POST', '/api/items/nothing/pass', { to: 'news-worker' })).statusCode).toBe(404)
    expect((await call('POST', '/api/items/nothing/pass', {})).statusCode).toBe(400)
  })
  it('rejects a foreign Host or Origin', async () => {
    expect((await call('GET', '/api/state', undefined, { host: 'evil.example' })).statusCode).toBe(403)
    expect((await call('GET', '/api/state', undefined, { host: 'localhost:9999' })).statusCode).toBe(403)
    expect((await call('GET', '/api/state', undefined, { origin: 'https://evil.example' })).statusCode).toBe(403)
    expect((await call('GET', '/api/state', undefined, { host: '127.0.0.1:4317', origin: 'http://127.0.0.1:4317' })).statusCode).toBe(200)
  })
  it('puts a question aside and brings it back, live', async () => {
    const dir = join(root, '.claude/projects', join(root, 'ever-news').replace(/[^a-zA-Z0-9]/g, '-'))
    mkdirSync(dir)
    writeFileSync(join(dir, 'nw.jsonl'), `${fx.closing('Which colour?', { sessionId: 'nw', cwd: join(root, 'ever-news'), id: 'c/1' })}\n`)
    collector.tick()
    const events: TowerEvent[] = []
    collector.subscribe((e) => events.push(e))
    expect((await call('PUT', '/api/items/c%2F1/aside')).statusCode).toBe(204)
    expect(events).toMatchObject([{ type: 'items', items: [{ id: 'c/1', forYou: 'done', aside: true }] }])
    expect((await call('DELETE', '/api/items/c%2F1/aside')).statusCode).toBe(204)
    expect((await state()).items).toMatchObject([{ forYou: 'open' }])
    expect((await call('PUT', '/api/items/unknown/aside')).statusCode).toBe(404)
  })
  it('suggests a reply only for a question that is open and can be answered here', async () => {
    const dir = join(root, '.claude/projects', join(root, 'ever-news').replace(/[^a-zA-Z0-9]/g, '-'))
    mkdirSync(dir)
    const nw = { sessionId: 'nw', cwd: join(root, 'ever-news') }
    writeFileSync(join(dir, 'nw.jsonl'), `${fx.closing('Which colour?', { ...nw, id: 'c1' })}\n`)
    writeFileSync(join(dir, 'nx.jsonl'), `${fx.closing('Shall I merge it?', { ...nw, sessionId: 'nx', id: 'c2' })}\n`)
    collector.tick()
    await collector.refreshStates()
    expect((await state()).items.map((i) => i.forYou)).toEqual(['open', 'open'])
    expect((await call('POST', '/api/items/c1/suggestion')).json()).toEqual({ text: 'Use blue.' })
    expect(suggester).toHaveBeenCalledWith(expect.objectContaining({ id: 'c1' }), 'claude')
    // Only the console can approve this one.
    expect((await call('POST', '/api/items/c2/suggestion')).json()).toEqual({ text: null })
    expect((await call('PUT', '/api/items/c1/aside')).statusCode).toBe(204)
    expect((await call('POST', '/api/items/c1/suggestion')).json()).toEqual({ text: null })
    expect(suggester).toHaveBeenCalledTimes(1)
    expect((await call('POST', '/api/items/unknown/suggestion')).statusCode).toBe(404)
    expect((await call('POST', '/api/items/c1/suggestion', undefined, { origin: 'https://evil.example' })).statusCode).toBe(403)
  })
  describe('messages', () => {
    const id = '3f1c2a52-6b0e-4a5e-9f43-0d8c5a1b7e11'
    const valid = { id, to: [{ personId: 'news-liaison', session: 'ever-news-liaison' }], text: 'Yes', urgent: false, answers: null }
    beforeEach(async () => {
      const dir = join(root, '.claude/projects', join(root, 'ever-news').replace(/[^a-zA-Z0-9]/g, '-'))
      mkdirSync(dir)
      writeFileSync(join(dir, 'nl.jsonl'), `${fx.agentSetting('ever-news-liaison', 'nl')}\n${fx.userTurn('x', { sessionId: 'nl', cwd: join(root, 'ever-news') })}\n`)
      collector.tick()
      await collector.refreshStates()
    })
    it('are sent, shown at once and updated live', async () => {
      const events: TowerEvent[] = []
      collector.subscribe((e) => events.push(e))
      expect((await call('POST', '/api/messages', valid)).statusCode).toBe(202)
      await vi.waitFor(() => expect(events.flatMap((e) => (e.type === 'items' ? e.items.map((i) => i.outgoing?.state) : []))).toEqual(['sending', 'sent']))
      expect((await state()).items).toMatchObject([{ via: 'reply', text: 'Yes' }])
    })
    it.each([
      ['an empty text', { text: ' \n ' }], ['a text that is too long', { text: 'x'.repeat(10_001) }], ['no receiver', { to: [] }],
      ['an unknown person', { to: [{ personId: 'nobody', session: 'x' }] }], ['no usable id', { id: 'a' }],
    ])('are refused with %s', async (_, change) => {
      expect((await call('POST', '/api/messages', { ...valid, ...change })).statusCode).toBe(400)
      expect(courier).not.toHaveBeenCalled()
    })
    it('are refused with a reason when the agent is not running', async () => {
      expect((await call('DELETE', '/api/messages/unknown')).statusCode).toBe(404)
      expect((await call('DELETE', '/api/items/unknown')).statusCode).toBe(404)
      const refused = await call('POST', '/api/messages', { ...valid, to: [{ personId: 'admin-worker', session: 'x' }] })
      expect(refused.statusCode).toBe(409)
      expect(refused.json<{ message: string }>().message).toBe('Alex W Admin is not running.')
    })
    it('are never accepted from another website', async () => {
      expect((await call('POST', '/api/messages', valid, { origin: 'https://evil.example' })).statusCode).toBe(403)
      expect((await call('POST', '/api/messages', Buffer.from(JSON.stringify(valid)), { 'content-type': 'text/plain' })).statusCode).toBeGreaterThanOrEqual(400)
      expect(courier).not.toHaveBeenCalled()
    })
  })
  it('protects the page against injected content', async () => {
    expect((await call('GET', '/api/state')).headers['content-security-policy']).toContain("default-src 'self'")
  })
  it('creates, renames and deletes a conversation', async () => {
    const made = await call('POST', '/api/conversations', { name: ' Mine ', members: ['admin-worker', 'news-worker'], updates: 'none' })
    expect(made.statusCode).toBe(201)
    const { id } = made.json<{ id: string }>()
    expect((await call('PATCH', `/api/conversations/${id}`, { name: 'Ours' })).json()).toMatchObject({ id, name: 'Ours', members: ['admin-worker', 'news-worker'] })
    expect((await call('DELETE', `/api/conversations/${id}`)).statusCode).toBe(204)
    expect((await state()).conversations).toHaveLength(5)
  })
  it('refuses wrong conversations with a readable message', async () => {
    const few = await call('POST', '/api/conversations', { name: 'x', members: [], updates: 'none' })
    expect(few.statusCode).toBe(400)
    expect(few.json<{ message: string }>().message).toMatch(/Choose someone/)
    expect((await call('POST', '/api/conversations', { name: 'x', members: ['admin-worker', 'admin-worker'], updates: 'none' })).json()).toMatchObject({ members: ['admin-worker'] })
    expect((await call('POST', '/api/conversations', { name: 'x', members: ['admin-worker', 'nobody'], updates: 'none' })).statusCode).toBe(400)
    expect((await call('POST', '/api/conversations', { name: '  ', members: ['admin-worker', 'news-worker'], updates: 'none' })).statusCode).toBe(400)
    expect((await call('PATCH', '/api/conversations/nope', { name: 'x' })).statusCode).toBe(404)
  })
  it('closes a conversation and opens it again', async () => {
    const { id } = (await call('POST', '/api/conversations', { name: 'Mine', members: ['admin-worker'], updates: 'none' })).json<{ id: string }>()
    const isClosed = async () => (await state()).conversations.find((c) => c.id === id)?.closed ?? false
    expect(await isClosed()).toBe(false)
    expect((await call('PATCH', `/api/conversations/${id}`, { closed: true })).json()).toMatchObject({ id, name: 'Mine', closed: true })
    expect(await isClosed()).toBe(true)
    await call('PATCH', `/api/conversations/${id}`, { name: 'Ours' })
    expect(await isClosed()).toBe(true)
    await call('PATCH', `/api/conversations/${id}`, { closed: false })
    expect(await isClosed()).toBe(false)
    expect((await call('PATCH', `/api/conversations/${id}`, {})).statusCode).toBe(400)
  })
  it('never closes or deletes Home, a team or a ready-made group', async () => {
    const before = (await state()).conversations
    expect(before.map((c) => c.id)).toEqual(expect.arrayContaining(['everything', 'liaisons', 'updates', 'team-ever-news']))
    for (const { id } of before) {
      expect((await call('PATCH', `/api/conversations/${id}`, { closed: true })).statusCode).toBe(400)
      expect((await call('DELETE', `/api/conversations/${id}`)).statusCode).toBe(400)
    }
    expect((await state()).conversations).toEqual(before)
  })
  it('will not delete or rename Home', async () => {
    expect((await call('DELETE', '/api/conversations/everything')).statusCode).toBe(400)
    expect((await call('PATCH', '/api/conversations/everything', { name: 'x' })).statusCode).toBe(400)
  })
  it('shows the picture of the user from the data folder', async () => {
    const photo = async () => (await call('GET', '/api/state')).json<{ yourPhoto: string | null }>().yourPhoto
    expect(await photo()).toBeNull()
    writeFileSync(join(config.dataDir, 'photos', 'you.png'), png)
    const url = await photo()
    expect(url).toMatch(/^\/photos\/you\.png\?v=\d+$/)
    expect((await call('GET', url!)).rawPayload).toEqual(png)
  })
  it('saves and removes the picture of the user, and keeps the old one when the new one is no picture', async () => {
    const dir = join(config.dataDir, 'photos')
    const yours = async () => (await call('GET', '/api/state')).json<{ yourPhoto: string | null }>().yourPhoto
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(20)])
    writeFileSync(join(dir, 'you.png'), png)
    expect((await call('PUT', '/api/you/photo', Buffer.from('<svg/>'), { 'content-type': 'image/jpeg' })).statusCode).toBe(415)
    expect((await call('PUT', '/api/you/photo', { a: 1 })).statusCode).toBe(415)
    expect(await yours()).toMatch(/you\.png/)
    expect((await call('PUT', '/api/you/photo', jpeg, { 'content-type': 'image/jpeg' })).statusCode).toBe(204)
    expect(readdirSync(dir).filter((f) => /^(you|new)/.test(f))).toEqual(['you.jpg'])
    expect((await call('GET', (await yours())!)).rawPayload).toEqual(jpeg)
    expect((await call('DELETE', '/api/you/photo')).statusCode).toBe(204)
    expect(await yours()).toBeNull()
  })
  it('renames a person and stores a photo', async () => {
    expect((await call('PATCH', '/api/people/news-worker', { name: 'Tom W News' })).json()).toMatchObject({ name: 'Tom W News' })
    expect((await call('PATCH', '/api/people/nobody', { name: 'x' })).statusCode).toBe(404)
    const put = await call('PUT', '/api/people/news-worker/photo', png, { 'content-type': 'image/png' })
    expect(put.statusCode).toBe(200)
    const { photo } = put.json<{ photo: string }>()
    const image = await call('GET', photo)
    expect(image.statusCode).toBe(200)
    expect(image.headers['content-type']).toBe('image/png')
    expect(image.rawPayload.equals(png)).toBe(true)
  })
  it('refuses a photo that is too large or not an image', async () => {
    expect((await call('PUT', '/api/people/news-worker/photo', Buffer.concat([png, Buffer.alloc(2 * 1024 * 1024)]), { 'content-type': 'image/png' })).statusCode).toBe(413)
    expect((await call('PUT', '/api/people/news-worker/photo', Buffer.from('<svg/>'), { 'content-type': 'image/svg+xml' })).statusCode).toBe(415)
    expect((await call('PUT', '/api/people/news-worker/photo', Buffer.from('<script>'), { 'content-type': 'image/png' })).statusCode).toBe(415)
    expect((await call('PUT', '/api/people/nobody/photo', png, { 'content-type': 'image/png' })).statusCode).toBe(404)
  })
  it('sends a new item to a connected client', async () => {
    await app.listen({ host: '127.0.0.1', port: 0 })
    const port = (app.server.address() as AddressInfo).port
    config.port = port
    const response = await fetch(`http://127.0.0.1:${port}/api/events`)
    expect(response.headers.get('content-type')).toBe('text/event-stream')
    const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader()
    const dir = join(root, '.claude/projects', config.repos[0]!.path.replace(/[^a-zA-Z0-9]/g, '-'))
    mkdirSync(dir)
    writeFileSync(join(dir, 'aw.jsonl'), fx.sent('ever-news-liaison', 'Hi live', { id: 't1', sessionId: 'aw', cwd: config.repos[0]!.path }) + '\n')
    collector.tick()
    let seen = ''
    while (!seen.includes('\n\n') || !seen.includes('data:')) seen += (await reader.read()).value ?? ''
    expect(JSON.parse(/data: (.*)/.exec(seen)![1]!)).toMatchObject({ type: 'items', items: [{ text: 'Hi live' }], removed: [] })
    await reader.cancel()
  })
})

describe('main', () => {
  it('notices another program that answers at localhost', async () => {
    const other = createServer().listen(0, '::1')
    await new Promise((r) => other.once('listening', r))
    const { port } = other.address() as AddressInfo
    const file = join(root, 'config.json')
    writeFileSync(file, JSON.stringify({ ...config, port }))
    const started = startMain(file)
    const code = await Promise.race([started.exit, new Promise((r) => setTimeout(r, 3000, 'still running'))])
    started.p.kill()
    await new Promise((r) => other.close(r))
    expect(code).toBe(1)
    expect(started.output()).toMatch(/already in use/)
  })
  const startMain = (file: string) => {
    // Without the programs of this computer: it must not start the real Signal CLI.
    const p = spawn(process.execPath, [resolve('src/server/main.ts'), file], { env: { ...process.env, PATH: '/usr/bin:/bin' } })
    let output = ''
    p.stdout.on('data', (d) => { output += d }); p.stderr.on('data', (d) => { output += d })
    return { p, output: () => output, exit: new Promise<number | null>((done) => p.on('exit', done)) }
  }
  it('explains when it is already running, and stops cleanly', async () => {
    const free = createServer().listen(0, '127.0.0.1')
    await new Promise((r) => free.once('listening', r))
    const { port } = free.address() as AddressInfo
    await new Promise((r) => free.close(r))
    const file = join(root, 'config.json')
    writeFileSync(file, JSON.stringify({ ...config, port }))
    const first = startMain(file)
    await expect.poll(first.output, { timeout: 5000 }).toContain(`http://localhost:${port}`)
    const second = startMain(file)
    expect(await second.exit).toBe(1)
    expect(second.output()).toMatch(new RegExp(`${port}.*in use`))
    expect((await fetch(`http://127.0.0.1:${port}/api/state`)).status).toBe(200)
    first.p.kill('SIGINT')
    expect(await first.exit).toBe(0)
  }, 15_000)
})

it('pauses the messages between agents', async () => {
  expect((await call('PUT', '/api/mail', { paused: true })).statusCode).toBe(204)
  expect((await call('GET', '/api/state')).json()).toMatchObject({ mail: { paused: true } })
  expect((await call('PUT', '/api/mail', { paused: 'yes' })).statusCode).toBe(400)
})
