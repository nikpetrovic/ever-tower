import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SendOutcome } from '../../src/server/courier.ts'
import { introductionFor } from '../../src/server/introduction.ts'
import { createOutbox } from '../../src/server/outbox.ts'
import { openStore } from '../../src/server/store.ts'
import type { Store } from '../../src/server/store.ts'
import type { PersonState } from '../../src/shared/types.ts'
import { piConfig, testConfig } from '../config.ts'

let store: Store
const nora = 'news-liaison'
const running = (sessionId: string): PersonState[] =>
  [{ personId: nora, status: 'idle', sessions: ['ever-news-liaison'], consoles: [{ name: 'ever-news-liaison', status: 'idle', attachId: null, sessionId }] }]
let states = running('s1')
const courier = vi.fn(async (_to: string, _text: string): Promise<SendOutcome> => ({ ok: true, msgId: 'm', exact: true }))
const outbox = () => createOutbox({ store, courier, states: () => states, onChange: () => {} })
let n = 0
const send = async (o = {}) => {
  await outbox().send({ id: `a${++n}`, to: [{ personId: nora, session: 'ever-news-liaison' }], text: 'Hi', urgent: false, answers: null, ...o })
  return courier.mock.calls.at(-1)![1]
}
beforeEach(() => { store = openStore(':memory:', testConfig); states = running('s1'); courier.mockClear() })

describe('the introduction', () => {
  it('says who the agent is, what character it has, and who else is there', () => {
    const people = openStore(':memory:', piConfig).people().map((p) => (p.id === 'max' ? { ...p, character: 'Calm and brief' } : p))
    const text = introductionFor(people.find((p) => p.id === 'max')!, people)
    expect(text).toContain('You are Max W Eversoft, worker in eversoft')
    expect(text).toContain('Calm and brief')
    expect(text).toContain('Nora L News (liaison in ever-news)')
    expect(text.match(/Max W Eversoft/g)).toHaveLength(1)
  })
  it('tells only a liaison to leave the user alone', () => {
    const { people } = testConfig
    const about = (id: string) => introductionFor(people.find((p) => p.id === id)!, people)
    expect(about('news-liaison')).toContain('Never contact me on your own')
    expect(about('news-worker')).not.toContain('Never contact me')
  })
  it('tells everyone who talks with the user how to ask for what only the user can provide', () => {
    const { people } = testConfig
    const about = (id: string) => introductionFor(people.find((p) => p.id === id)!, people)
    expect(about('news-worker')).toContain('```needed')
    expect(about(nora)).not.toContain('```needed')
  })
  it('tells only an auditor where the reports belong', () => {
    const { people } = testConfig
    const worker = people.find((p) => p.id === 'news-worker')!
    const of = (role: string) => introductionFor({ ...worker, role }, people, undefined, '/tower/data/audits/ever-news')
    expect(of('security auditor')).toContain('The folder for your reports is /tower/data/audits/ever-news.')
    expect(of('worker')).not.toContain('reports is')
  })
  it('gives each project its own folder for reports', async () => {
    store = openStore(':memory:', { ...testConfig, people: testConfig.people.map((p) => (p.id === nora ? { ...p, role: 'test auditor' } : p)) })
    await createOutbox({ store, reportsDir: '/data/audits', courier, states: () => states, onChange: () => {} }).send({ id: 'r1', to: [{ personId: nora, session: 'ever-news-liaison' }], text: 'Hi', urgent: false, answers: null })
    expect(courier.mock.calls.at(-1)![1]).toContain('reports is /data/audits/ever-news.')
  })
  it('follows the first message to a session, and is not repeated', async () => {
    expect(await send()).toMatch(/^Hi\n\n---\n[\s\S]*You are Nora L News/)
    expect(await send()).toBe('Hi')
  })
  it('comes again in a new session, and when the team or a character changes', async () => {
    await send()
    states = running('s2')
    expect(await send()).toContain('You are Nora')
    expect(await send()).toBe('Hi')
    store.updatePerson('admin-worker', { name: 'Adam W Admin' })
    expect(await send()).toContain('Adam W Admin')
    store.updatePerson(nora, { character: 'Very formal' })
    expect(await send()).toContain('Very formal')
    expect(await send()).toBe('Hi')
  })
  it('comes again after a day, because long sessions forget', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-01-02T10:00:00Z') })
    await send()
    vi.setSystemTime(new Date('2026-01-03T10:01:00Z'))
    expect(await send()).toContain('You are Nora')
    vi.useRealTimers()
  })
  it('comes again when the message with it did not arrive', async () => {
    courier.mockResolvedValueOnce({ ok: false, reason: 'No', unknown: false })
    await send()
    expect(await send()).toContain('You are Nora')
  })
  it('never holds up an urgent message', async () => {
    expect(await send({ urgent: true })).toBe('URGENT\nHi')
  })
  it('stays out of the history', async () => {
    await send()
    expect(store.facts().outgoing[0]).toMatchObject({ text: 'Hi', intro: expect.stringContaining('You are Nora') })
  })
})

describe('a character', () => {
  it('is there for everyone, from the settings or else ready-made, and can be changed', () => {
    const first = store.people()[0]!
    expect(first.character).toBeTruthy()
    expect(store.people()[0]!.character).toBe(first.character)
    const config = { ...testConfig, people: testConfig.people.map((p) => ({ ...p, character: 'Dry' })) }
    const other = openStore(':memory:', config)
    expect(other.people()[0]!.character).toBe('Dry')
    expect(other.updatePerson(first.id, { character: 'Loud' })).toMatchObject({ character: 'Loud', name: first.name })
    expect(other.updatePerson(first.id, { name: 'Al' })).toMatchObject({ character: 'Loud', name: 'Al' })
  })
})
