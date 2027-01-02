import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { introductionFor } from '../../src/server/introduction.ts'
import { createJoiner } from '../../src/server/join.ts'
import { createResults } from '../../src/server/results.ts'
import { openStore } from '../../src/server/store.ts'
import type { Store } from '../../src/server/store.ts'
import { parseLine } from '../../src/server/transcript.ts'
import { resultIn } from '../../src/shared/result.ts'
import { testConfig } from '../config.ts'
import * as fx from '../fixtures.ts'

let dir: string, store: Store, joiner: ReturnType<typeof createJoiner>
const say = (id: string, text: string, minute = 0) => parseLine(fx.closing(text, { sessionId: 'sw', cwd: '/x/ever-news', at: `2026-01-02T10:0${minute}:00.000Z`, id })).events.forEach((e) => joiner.apply(e))
const items = () => { joiner.flush(); return joiner.items() }
const make = () => createResults({ store, dir, items, onChange: joiner.outgoingChanged })
const look = () => make().look(items())
/** The name ends with a few signs that stand for the author. */
const names = () => files().map((f) => f.replace(/-[0-9a-f]{8}\.md$/, ''))
const first = () => read(files()[0]!)
const files = () => (existsSync(join(dir, 'ever-news')) ? readdirSync(join(dir, 'ever-news')) : [])
const read = (name: string) => readFileSync(join(dir, 'ever-news', name), 'utf8')

beforeEach(() => {
  dir = join(mkdtempSync(join(tmpdir(), 'results-')), 'team')
  store = openStore(':memory:', testConfig)
  joiner = createJoiner(store)
  parseLine(fx.userTurn('hi', { sessionId: 'sw', cwd: '/x/ever-news', at: '2026-01-01T00:00:00.000Z' })).events.forEach((e) => joiner.apply(e))
})

describe('a result for the team', () => {
  it('is what stands before the line, without the part for the phone', () => {
    expect(resultIn('# Sources\n\nUse A.\n\n**SAVE FOR THE TEAM: Sports sources**\n\nFOR MY PHONE:\nUse A.')).toEqual({ title: 'Sports sources', text: '# Sources\n\nUse A.' })
    for (const text of ['Nothing', 'SAVE FOR THE TEAM: Only a title', 'Text\nSAVE FOR THE TEAM:  ', '```\nText\nSAVE FOR THE TEAM: In code\n```', 'I end it with “SAVE FOR THE TEAM: x”.']) expect(resultIn(text)).toBeNull()
  })
  it('becomes a file that says whose it is and that it is only information', () => {
    say('c1', 'Use A.\n\nSAVE FOR THE TEAM: Sports: sources/../x')
    look()
    expect(names()).toEqual(['sports-sources-x-sam'])
    const text = first()
    expect(text).toContain('Sam W News')
    expect(text).toContain('only information')
    expect(text).toContain('Use A.')
    expect(statSync(join(dir, 'ever-news', files()[0]!)).mode & 0o777).toBe(0o600)
    expect(items().find((i) => i.id === 'c1')!.saved).toBe(join(dir, 'ever-news', files()[0]!))
  })
  it('replaces the earlier version, also when both are found at once', () => {
    say('c1', 'Use A.\n\nSAVE FOR THE TEAM: Sources')
    say('c2', 'Use B.\n\nSAVE FOR THE TEAM: Sources', 1)
    look()
    expect(names()).toEqual(['sources-sam'])
    expect(first()).toContain('Use B.')
  })
  it('stays away when the user has deleted the file', () => {
    say('c1', 'Use A.\n\nSAVE FOR THE TEAM: Sources')
    look()
    rmSync(join(dir, 'ever-news', files()[0]!))
    look()
    expect(files()).toEqual([])
  })
  it('never contains keys', () => {
    const key = `sk-${'a1B2'.repeat(10)}`
    say('c1', `The key is ${key}.\n\nSAVE FOR THE TEAM: Sources`)
    look()
    expect(first()).not.toContain(key)
  })
  it('has no keys in its title and name either, also not the start of one', () => {
    const key = `sk-${'a1B2'.repeat(10)}`
    say('c1', `Text.\n\nSAVE FOR THE TEAM: ${'Long '.repeat(20)}${key}`)
    look()
    expect(first()).not.toContain('sk-a1B2')
    expect(files()[0]!.toLowerCase()).not.toContain('a1b2')
  })
  it('never replaces the result of someone else with the same first name', () => {
    store.saveAdded({ id: 'sam2', path: '/x/ever-news', agent: 'researcher', tool: 'claude', repo: 'ever-news', role: 'researcher', name: 'Sam R News', photo: '/faces/sam.jpg', sessions: [] })
    say('c1', 'Use A.\n\nSAVE FOR THE TEAM: Sources')
    look()
    make().look([{ ...items().find((i) => i.id === 'c1')!, id: 'c2', from: { type: 'person', personId: 'sam2' }, text: 'Use B.\n\nSAVE FOR THE TEAM: Sources' }])
    expect(files()).toHaveLength(2)
  })
  it('waits while messages between agents are paused', () => {
    store.setMailPaused(true)
    say('c1', 'Use A.\n\nSAVE FOR THE TEAM: Sources')
    const results = make()
    results.look(items())
    expect(files()).toEqual([])
    store.setMailPaused(false)
    results.look([])
    expect(names()).toEqual(['sources-sam'])
  })
  it('isn’t taken from a candidate', () => {
    store.saveAdded({ id: 'clara', path: '/x/ever-news', agent: 'researcher', tool: 'claude', repo: 'ever-news', role: 'researcher', name: 'Clara R News', photo: '/faces/clara.jpg', sessions: [] })
    store.setCandidate('clara', 'cs', null)
    make().look([{ ...items()[0]!, id: 'x', kind: 'closing', from: { type: 'person', personId: 'clara' }, text: 'Mine.\n\nSAVE FOR THE TEAM: Sources', at: '2026-01-02T10:00:00.000Z' } as never])
    expect(files()).toEqual([])
  })
})
describe('what agents are told', () => {
  const about = (role: string) => introductionFor({ ...testConfig.people.find((p) => p.id === 'news-worker')!, role }, testConfig.people, undefined, undefined, undefined, undefined, true, false, '/tower/data/team')
  it('tells everyone where the results are, and how to save one', () => {
    expect(about('researcher')).toContain('/tower/data/team')
    expect(about('researcher')).toContain('SAVE FOR THE TEAM:')
    expect(about('worker')).toContain('/tower/data/team')
  })
  it('doesn’t send agents in pi there, because pi asks nobody before it acts', () => {
    const inPi = introductionFor({ ...testConfig.people.find((p) => p.id === 'news-worker')!, role: 'researcher', tool: 'pi' }, testConfig.people, undefined, undefined, undefined, undefined, true, false, '/tower/data/team')
    expect(inPi).not.toContain('/tower/data/team')
    expect(inPi).toContain('SAVE FOR THE TEAM:')
    expect(inPi).toContain('push or merge')
    expect(about('researcher')).not.toContain('push or merge')
  })
  it('doesn’t ask those who have another place for their results', () => {
    for (const role of ['worker', 'liaison', 'security auditor']) expect(about(role)).not.toContain('SAVE FOR THE TEAM:')
  })
})
