import { describe, expect, it } from 'vitest'
import { compareInbox, parseInbox } from '../../src/server/inbox.ts'

const colour = '2026-01-02 Pick a colour for the big new button\n  on the start page'
const inbox = (user: string[], worker: string[] = [], info: string[] = []) => {
  const list = (items: string[]) => items.map((i) => `- ${i}\n`).join('')
  return `# Inbox\n\nSome words.\n\n## Needs the user\n\n${list(user)}\n## Needs the working agent\n\n${list(worker)}\n## For information\n${list(info)}`
}
const v1 = inbox([colour], [], ['2026-01-01 Started'])

describe('parseInbox', () => {
  it('reads bullets with their section, date and following lines', () => {
    expect(parseInbox(v1)).toEqual([
      { section: 'user', text: colour, date: '2026-01-02', edited: false },
      { section: 'info', text: '2026-01-01 Started', date: '2026-01-01', edited: false },
    ])
  })
  it('keeps a bullet under a heading it does not know, as information', () => {
    expect(parseInbox('## Needs the user (urgent)\n- Decide\n').map((n) => [n.section, n.text])).toEqual([['info', 'Decide']])
  })
  it('keeps the section under a smaller heading', () => {
    expect(parseInbox('## Needs the user\n- One\n### Release\n- Two\n## For information\n- Three\n').map((n) => [n.section, n.text])).toEqual([['user', 'One'], ['user', 'Two'], ['info', 'Three']])
  })
  it('does not take a code comment for a heading', () => {
    const code = 'Run this:\n  ```sh\n# build\n- x\n  ```'
    expect(parseInbox(`## Needs the user\n- ${code}\n- Next\n`).map((n) => [n.section, n.text])).toEqual([['user', code], ['user', 'Next']])
  })
  it('finds the next section after a code block that was never closed', () => {
    expect(parseInbox('## For information\n- a\n```\n## Needs the user\n- b\n').map((n) => n.section)).toEqual(['info', 'user'])
  })
  it('keeps nested bullets inside their parent', () => {
    expect(parseInbox('## Needs the working agent\n- Do it\n  - part one\n  - part two\n')).toEqual([
      { section: 'worker', text: 'Do it\n  - part one\n  - part two', date: null, edited: false }])
  })
})

describe('compareInbox', () => {
  it('returns everything the first time and nothing when unchanged', () => {
    expect(compareInbox(null, v1)).toHaveLength(2)
    expect(compareInbox(v1, v1)).toEqual([])
  })
  it('finds a new bullet', () => {
    expect(compareInbox(v1, inbox([colour, '2026-01-03 New question'], [], ['2026-01-01 Started']))).toEqual([
      { section: 'user', text: '2026-01-03 New question', date: '2026-01-03', edited: false }])
  })
  it('gives one edited note when a bullet is marked done', () => {
    const after = inbox([`[done 2026-01-03] ${colour}`], [], ['2026-01-01 Started'])
    expect(compareInbox(v1, after)).toEqual([expect.objectContaining({ edited: true, text: `[done 2026-01-03] ${colour}` })])
  })
  it('gives one edited note when text is added at the end', () => {
    expect(compareInbox(v1, inbox([`${colour} DONE: green`], [], ['2026-01-01 Started']))).toEqual([expect.objectContaining({ edited: true })])
  })
  it('gives nothing when a bullet moves to another section or is deleted', () => {
    expect(compareInbox(v1, inbox([], [colour], ['2026-01-01 Started']))).toEqual([])
    expect(compareInbox(v1, inbox([], [], []))).toEqual([])
  })
  it('gives nothing when only spacing around bullets changes', () => {
    expect(compareInbox(v1, v1.replace('- 2026', '\n- 2026') + '\n\n')).toEqual([])
  })
})
