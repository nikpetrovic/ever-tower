import { mkdtempSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { beforeEach, describe, expect, it } from 'vitest'
import { openStore } from '../../src/server/store.ts'
import { testConfig } from '../config.ts'

let file: string
beforeEach(() => { file = join(mkdtempSync(join(tmpdir(), 'tower-')), 'data', 'tower.db') })

describe('store', () => {
  it('calls the page with everything "Home", also in an existing database', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'tower-store-')), 'tower.db')
    const old = openStore(path, testConfig)
    old.saveConversation({ ...old.conversations()[0]!, name: 'Everything' })
    const names = openStore(path, testConfig).conversations().map((c) => [c.id, c.name])
    expect(names[0]).toEqual(['everything', 'Home'])
  })
  it('starts with the five conversations', () => {
    const s = openStore(file, testConfig)
    expect(s.conversations()).toEqual([
      { id: 'everything', name: 'Home', members: 'all', updates: 'with' },
      { id: 'liaisons', name: 'Liaisons', members: ['admin-liaison', 'news-liaison'], updates: 'none' },
      { id: 'team-ever-admin', name: 'ever-admin team', members: ['admin-worker', 'admin-liaison'], updates: 'with' },
      { id: 'team-ever-news', name: 'ever-news team', members: ['news-liaison', 'news-worker'], updates: 'with' },
      { id: 'updates', name: 'Worker updates', members: ['admin-worker', 'news-worker'], updates: 'only' },
    ])
    s.close()
  })
  it('remembers everything after reopening', () => {
    const a = openStore(file, testConfig)
    a.setPosition('/f', { offset: 5, inode: 9 })
    a.setInboxText('ever-admin', 'hello')
    a.updatePerson('news-worker', { name: 'Tom W News' })
    a.updatePerson('news-worker', { photo: '/faces/x.png' })
    a.saveConversation({ id: 'c1', name: 'Mine', members: ['admin-worker', 'news-worker'], updates: 'none' })
    a.saveConversation({ id: 'c1', name: 'Renamed', members: ['admin-worker', 'news-worker'], updates: 'none' })
    a.deleteConversation('liaisons')
    a.close()
    const b = openStore(file, testConfig)
    expect(b.position('/f')).toEqual({ offset: 5, inode: 9 })
    expect(b.position('/other')).toBeNull()
    expect(b.inboxText('ever-admin')).toBe('hello')
    expect(b.inboxText('ever-news')).toBeNull()
    expect(b.people().find((p) => p.id === 'news-worker')).toMatchObject({ name: 'Tom W News', photo: '/faces/x.png', role: 'worker' })
    expect(b.conversations().map((c) => c.name)).toEqual(['Home', 'ever-admin team', 'ever-news team', 'Worker updates', 'Renamed'])
    b.close()
  })
  it('is readable only by the user', () => {
    openStore(file, testConfig).close()
    expect(statSync(file).mode & 0o777).toBe(0o600)
    expect(statSync(join(file, '..')).mode & 0o777).toBe(0o700)
  })
  it('undoes a failed transaction', () => {
    const s = openStore(':memory:', testConfig)
    expect(() => s.transaction(() => { s.setInboxText('ever-admin', 'x'); throw new Error('stop') })).toThrow('stop')
    expect(s.inboxText('ever-admin')).toBeNull()
  })
})

describe('a database from before messages to everyone', () => {
  it('keeps its messages and takes new ones', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'tower-')), 'tower.db')
    const old = new DatabaseSync(file)
    old.exec("CREATE TABLE outgoing (id TEXT PRIMARY KEY, at TEXT, person TEXT, text TEXT, urgent INTEGER, answers TEXT, state TEXT, reason TEXT, msg_id TEXT); INSERT INTO outgoing VALUES ('a', '1', 'p', 'Old', 0, NULL, 'sent', NULL, 'm')")
    old.close()
    const store = openStore(file, testConfig)
    store.addOutgoing({ id: 'b', at: '2', to: 'p', text: 'New', urgent: false, answers: null, audience: 'all', state: 'sending', reason: null, msgId: null })
    expect(store.facts().outgoing.map((o) => [o.text, o.audience ?? null])).toEqual([['Old', null], ['New', 'all']])
    store.close()
  })
})

it('gives every installation a seed of its own, and keeps it', () => {
  const [a, b] = [0, 1].map(() => mkdtempSync(join(tmpdir(), 'tower-seed-')))
  const seedIn = (dataDir: string) => openStore(join(dataDir, 'tower.db'), testConfig).seed()
  expect(seedIn(a!)).toBe(seedIn(a!))
  expect(seedIn(a!)).not.toBe(seedIn(b!))
})

it('keeps the order of the messages on the phone in a database from before', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'et-')), 'old.db')
  const old = new DatabaseSync(path)
  old.exec(`CREATE TABLE signal_messages (key TEXT PRIMARY KEY, kind TEXT, chat TEXT, at TEXT, text TEXT, state TEXT, reason TEXT, stamps TEXT, item TEXT);
    INSERT INTO signal_messages VALUES ('copy:1', 'copy', 'c1', '2026-01-02', 'A: one', 'sent', NULL, '[1]', '1'), ('copy:2', 'elsewhere', '', '2026-01-03', 'B: two', 'sent', NULL, '[2]', '2'), ('copy:3', 'copy', 'c1', '2026-01-04', 'A: three', 'dropped', NULL, '[]', '3')`)
  old.close()
  const store = openStore(path, testConfig)
  expect(store.lastSignalCopy('')?.key).toBe('copy:2')
  store.close()
})
