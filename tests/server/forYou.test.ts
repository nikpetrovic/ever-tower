import { beforeEach, describe, expect, it } from 'vitest'
import { compareInbox } from '../../src/server/inbox.ts'
import { createJoiner } from '../../src/server/join.ts'
import { openStore } from '../../src/server/store.ts'
import { testConfig } from '../config.ts'

const at = (minute: number) => new Date(Date.UTC(2026, 0, 2, 10, minute)).toISOString()
const question = '2026-01-02 Pick a colour for the big new button on the start page'
const inbox = (user: string[], worker: string[] = []) => `## Needs the user\n${user.map((u) => `- ${u}\n`).join('')}\n## Needs the working agent\n${worker.map((w) => `- ${w}\n`).join('')}`

let minute: number, change: (text: string) => void, states: () => (string | null)[], recipients: () => string[]
beforeEach(() => {
  minute = 0
  const store = openStore(':memory:', testConfig)
  const joiner = createJoiner(store, testConfig)
  change = (text) => {
    const before = store.inboxText('ever-news')
    compareInbox(before, text).forEach((n) => joiner.applyNote('ever-news', n, at(minute++), before === null))
    store.setInboxText('ever-news', text)
    joiner.inboxChanged()
    joiner.flush()
  }
  states = () => joiner.items().map((i) => i.forYou)
  recipients = () => joiner.items().map((i) => i.to!.type)
})

describe('notes for the user', () => {
  it('are open while they are in "Needs the user", and nothing else is', () => {
    change(inbox([question], ['Do it']))
    expect(states().toSorted()).toEqual(['open', null].toSorted())
  })
  it('are done when marked, and the old version counts as replaced', () => {
    change(inbox([question]))
    change(inbox([`[done 2026-01-03] ${question}`]))
    expect(states()).toEqual(['replaced', 'done'])
  })
  it('are done when marked at the end', () => {
    change(inbox([`${question} DONE 2026-01-03: green`]))
    expect(states()).toEqual(['done'])
  })
  it('stay open when only their text grows', () => {
    change(inbox([question]))
    change(inbox([`${question}. UPDATE: urgent`]))
    expect(states()).toEqual(['replaced', 'open'])
  })
  it('are done when removed or handed to the worker', () => {
    change(inbox([question, 'Other question']))
    change(inbox(['Other question'], [question]))
    expect(states().toSorted()).toEqual(['done', 'open'])
  })
  it('become yours when moved to "Needs the user"', () => {
    change(inbox([], ['Decide this']))
    change(inbox(['Decide this']))
    expect(states()).toEqual(['open'])
    expect(recipients()).toEqual(['you'])
  })
})
