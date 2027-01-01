import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { beforeEach, describe, expect, it } from 'vitest'
import { createJoiner } from '../../src/server/join.ts'
import { openStore } from '../../src/server/store.ts'
import type { Store } from '../../src/server/store.ts'
import { parseLine } from '../../src/server/transcript.ts'
import { testConfig } from '../config.ts'
import * as fx from '../fixtures.ts'

const at = (minute: number) => new Date(Date.UTC(2026, 0, 2, 10, minute)).toISOString()
const worker = (min: number, sessionId = 'nw') => ({ sessionId, cwd: '/x/ever-news', at: at(min) })
let store: Store
let joiner: ReturnType<typeof createJoiner>
const feed = (...lines: string[]) => lines.flatMap((l) => parseLine(l).events).forEach((e) => joiner.apply(e))
const states = () => { joiner.flush(); return joiner.items().filter((i) => i.kind === 'closing').map((i) => i.forYou) }

beforeEach(() => {
  store = openStore(':memory:', testConfig)
  joiner = createJoiner(store)
})

describe('closing replies', () => {
  it('are messages to you, word for word', () => {
    feed(fx.closing('All **done**.\n\nTests pass.', { ...worker(0), id: 'c1' }))
    joiner.flush()
    expect(joiner.items()).toMatchObject([{ id: 'c1', kind: 'closing', via: 'closing', at: at(0), from: { type: 'person', personId: 'news-worker' }, to: { type: 'you' }, text: 'All **done**.\n\nTests pass.', forYou: null, sessionId: 'nw' }])
  })
  it('leave out work in progress, subagents, errors and other projects', () => {
    feed(fx.closing('Reading…', { ...worker(0), stop: 'tool_use' }), fx.closing('Sub', { ...worker(1), sidechain: true }), fx.closing('Limit reached', { ...worker(2), apiError: true }),
      fx.closing('Elsewhere', { sessionId: 'z', cwd: '/other', at: at(3) }))
    expect(states()).toEqual([])
  })
  it('stay open with a question until you type in that console', () => {
    feed(fx.userTurn('Hi', worker(0)), fx.closing('Which colour?', worker(1)))
    expect(states()).toEqual(['open'])
    feed(fx.userTurn('Blue', worker(2)))
    expect(states()).toEqual(['done'])
  })
  it('are settled once you have written to the same agent in another session, but not to another agent', () => {
    feed(fx.closing('Should I merge it?', worker(0)), fx.userTurn('Hi', { sessionId: 'aw', cwd: '/x/ever-admin', at: at(1) }))
    expect(states()).toEqual(['open'])
    feed(fx.userTurn('Go on with the next one', worker(2, 'other')))
    expect(states()).toEqual(['done'])
  })
  it('are settled by a message from EverTower to another session of the same agent', () => {
    feed(fx.closing('Which colour?', worker(0)), fx.closing('Ready.', worker(1, 'other')))
    store.addOutgoing({ id: 'r1', at: at(2), to: 'news-worker', text: 'Go on', urgent: false, answers: null, state: 'sent', reason: null, msgId: 'm1' })
    feed(fx.received('Go on', { ...worker(2, 'other'), msgId: 'm1', name: 'EverTower', from: 'uds:/tmp/cc-socks/9.sock' }))
    expect(states()).toEqual(['done', null])
  })
  it('stay open when they say what only you can provide, without any question', () => {
    feed(fx.closing('Built.\n\n```needed\nwhat: The key of the dev server\nsteps:\n1. Open the file\n```', worker(0)))
    expect(states()).toEqual(['open'])
    feed(fx.userTurn('It is there', worker(1)))
    expect(states()).toEqual(['done'])
  })
  it('are answered by what you type while the agent is busy', () => {
    feed(fx.closing('Which colour?', worker(0)), fx.typedWhileBusy('Blue', worker(1)))
    expect(states()).toEqual(['done'])
  })
  it('are replaced by a newer question of the same session only', () => {
    feed(fx.closing('Which colour?', worker(0)), fx.closing('Which size?', worker(1, 'other')), fx.closing('Noted.', worker(2)))
    expect(states()).toEqual(['open', 'open', null])
    feed(fx.closing('Still: which colour?', worker(3)))
    expect(states()).toEqual(['replaced', 'open', null, 'open'])
  })
  it('are answered from EverTower', () => {
    feed(fx.closing('Which colour?', { ...worker(0), id: 'c1' }))
    store.addOutgoing({ id: 'r1', at: at(1), to: 'news-worker', text: 'Blue', urgent: false, answers: 'c1', state: 'failed', reason: null, msgId: null })
    joiner.outgoingChanged()
    expect(states()).toEqual(['open'])
    store.setOutgoing('r1', { state: 'sent', reason: null, msgId: 'm1' })
    joiner.outgoingChanged()
    expect(states()).toEqual(['done'])
  })
  it('stay open after an answer from EverTower while an approval is missing, until you type there or the agent replies', () => {
    const ask = () => {
      feed(fx.closing('Keep the colour?\n\nShould I merge it?', { ...worker(0), id: 'c1' }))
      store.addOutgoing({ id: 'r1', at: at(1), to: 'news-worker', text: 'Yes', urgent: false, answers: 'c1', state: 'sent', reason: null, msgId: 'm1' })
      feed(fx.received('Yes', { ...worker(1), msgId: 'm1', name: 'EverTower', from: 'uds:/tmp/cc-socks/9.sock' }))
    }
    ask()
    expect(states()).toEqual(['open'])
    feed(fx.closing('The colour stays.', worker(2)))
    expect(states()).toEqual(['done', null])
    store = openStore(':memory:', testConfig)
    joiner = createJoiner(store)
    ask()
    feed(fx.userTurn('Merge it', worker(3)))
    expect(states()).toEqual(['done'])
  })
  it('can be put aside without an answer, and brought back', () => {
    feed(fx.closing('Which colour?', { ...worker(0), id: 'c1' }))
    store.setAside('c1', true)
    joiner.outgoingChanged()
    expect(states()).toEqual(['done'])
    expect(joiner.items()[0]).toMatchObject({ aside: true })
    feed(fx.closing('Which size?', worker(1)))
    expect(states()).toEqual(['replaced', 'open'])
    store.setAside('c1', false)
    joiner.outgoingChanged()
    expect(joiner.items()[0]).not.toHaveProperty('aside')
  })
  it('are found in transcripts that an older version has already read', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'tower-')), 'tower.db')
    const first = openStore(file, testConfig)
    first.setPosition('/f', { offset: 5, inode: 9 })
    first.close()
    const again = openStore(file, testConfig)
    expect(again.position('/f')).toEqual({ offset: 5, inode: 9 })
    again.close()
    const old = new DatabaseSync(file)
    old.exec('DROP TABLE closings')
    old.close()
    const updated = openStore(file, testConfig)
    expect(updated.position('/f')).toBeNull()
    updated.close()
  })
})

describe('closing replies of a liaison', () => {
  const liaison = (min: number) => ({ sessionId: 'nl', cwd: '/x/ever-news', at: at(min) })
  const replies = () => { joiner.flush(); return joiner.items().filter((i) => i.kind === 'closing').map((i) => [i.to?.type ?? null, i.forYou]) }
  const fromAgent = (min: number) => fx.received('Is the key free?', { ...liaison(min), msgId: `a${min}`, name: 'ever-admin-liaison' })
  beforeEach(() => feed(fx.agentSetting('ever-news-liaison', 'nl')))

  it('are not messages to you when another agent wrote first', () => {
    feed(fromAgent(0), fx.closing('Answered ever-admin.', liaison(1)), fromAgent(2), fx.closing('Which colour?', liaison(3)))
    expect(replies()).toEqual([[null, null], [null, null]])
  })
  it('are messages to you after you wrote, in the console or here', () => {
    feed(fx.userTurn('Which keys are free?', liaison(0)), fx.closing('Two. Which one?', liaison(1)))
    expect(replies()).toEqual([['you', 'open']])
    store = openStore(':memory:', testConfig)
    joiner = createJoiner(store)
    store.addOutgoing({ id: 'r1', at: at(0), to: 'news-liaison', text: 'Hi', urgent: false, answers: null, state: 'sent', reason: null, msgId: 'm1' })
    feed(fx.agentSetting('ever-news-liaison', 'nl'), fx.received('Hi', { ...liaison(0), msgId: 'm1', name: 'EverTower' }), fx.closing('Hello!', liaison(1)))
    expect(replies()).toEqual([['you', null]])
  })
  it('are for nobody again after the direct reply, however soon', () => {
    feed(fx.userTurn('Wake up', liaison(0)), fx.closing('Awake!', liaison(1)), fromAgent(2), fx.closing('Answered ever-admin. Is that right?', liaison(3)), fx.closing('And one more thing: which colour?', liaison(4)))
    expect(replies()).toEqual([['you', null], [null, null], [null, null]])
  })
  it('answer you also when another agent writes in the meantime', () => {
    feed(fx.userTurn('Which keys are free?', liaison(0)), fromAgent(1), fx.closing('Two. Which one?', liaison(2)))
    expect(replies()).toEqual([['you', 'open']])
  })
  it('do not replace a question you were asked', () => {
    feed(fx.userTurn('Check the keys', liaison(0)), fx.closing('Which one?', liaison(1)), fromAgent(2), fx.closing('Is that right?', liaison(3)))
    expect(replies()).toEqual([['you', 'open'], [null, null]])
  })
})

describe('closing replies of someone who isn’t a worker', () => {
  const cora = (min: number) => ({ sessionId: 'co', cwd: '/tower', at: at(min) })
  const replies = () => { joiner.flush(); return joiner.items().filter((i) => i.kind === 'closing').map((i) => [i.to?.type ?? null, i.forYou]) }
  const fromAgent = (min: number) => fx.received('How far is it?', { ...cora(min), msgId: `a${min}`, name: 'Hugo' })
  beforeEach(() => store.saveAdded({ id: 'cora', path: '/tower', agent: 'tower-coordinator', tool: 'claude', repo: 'coordination', role: 'coordinator', name: 'Cora', photo: '/x.jpg', sessions: ['co'] }))

  it('are not messages to you when only another agent wrote', () => {
    feed(fromAgent(0), fx.closing('Hi Hugo! Is that enough?', cora(1)))
    expect(replies()).toEqual([[null, null]])
  })
  it('are the same for everyone employed, such as a researcher, but not for a worker', () => {
    store.saveAdded({ id: 'rita', path: '/r', agent: 'researcher', tool: 'claude', repo: 'ever-news', role: 'researcher', name: 'Rita', photo: '/y.jpg', sessions: ['ri'] })
    store.saveAdded({ id: 'will', path: '/w', agent: null, tool: 'claude', repo: 'ever-news', role: 'worker', name: 'Will', photo: '/z.jpg', sessions: ['wi'] })
    const asked = (sessionId: string, cwd: string) => [fx.received('How far?', { sessionId, cwd, at: at(0), msgId: `m-${sessionId}`, name: 'Hugo' }), fx.closing('Nearly done.', { sessionId, cwd, at: at(1) })]
    feed(...asked('ri', '/r'), ...asked('wi', '/w'))
    expect(replies().toSorted()).toEqual([[null, null], ['you', null]].toSorted())
  })
  it('are messages to you otherwise, also when another agent writes in the meantime', () => {
    feed(fx.closing('Hello!', cora(0)), fx.userTurn('Plan it', cora(1)), fromAgent(2), fx.closing('Which one?', cora(3)), fromAgent(4), fx.closing('Hi Hugo!', cora(5)))
    expect(replies()).toEqual([['you', null], ['you', 'open'], [null, null]])
  })
})
