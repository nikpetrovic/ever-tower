import { describe, expect, it } from 'vitest'
import { canSuggest, questionFor } from '../../src/shared/suggest.ts'
import type { OtherTool } from '../../src/shared/tools.ts'
import { testConfig } from '../config.ts'
import { closing, noteToYou } from '../items.ts'

const nora = testConfig.people.find((p) => p.id === 'news-liaison')!
const state = { personId: nora.id, status: 'idle' as const, sessions: ['news'], consoles: [{ name: 'news', status: 'idle' as const, attachId: null, sessionId: 's' }] }
const can = (text: string, tool?: OtherTool) => canSuggest(closing('news-liaison', text, { forYou: 'open', sessionId: 's', ...(tool && { tool }) }), state, { ...nora, ...(tool && { tool }) })

describe('a reply is suggested', () => {
  it('for a question that is shown in full, in every tool', () => {
    for (const tool of [undefined, 'pi', 'copilot'] as const) expect(can('Shall I start with blue?', tool)).toBe(true)
    expect(canSuggest({ ...noteToYou('news-liaison', 'Pick a colour.'), forYou: 'open' }, state, nora)).toBe(true)
  })
  it.each(['Shall I delete the old table?', 'The branch is ready to merge.\n\nShall I go ahead?', 'May I install it?'])('never for an approval, whatever the tool: %s', (text) => {
    for (const tool of [undefined, 'pi', 'copilot'] as const) expect(can(text, tool)).toBe(false)
  })
  it('only for a message that was open on the screen, the newest first', () => {
    const [old, long] = [closing('news-liaison', 'Which colour?', { forYou: 'open', sessionId: 's', at: '2026-01-01T10:00:00.000Z' }), closing('news-liaison', `${'More about it. '.repeat(20)}\n\nShall I do this?`, { forYou: 'open', sessionId: 's' })]
    const find = (...read: string[]) => questionFor([old, long], undefined, { people: [nora], states: [state], among: new Set(read) })
    expect(find()).toBeUndefined()
    expect(questionFor([old, long], undefined, { people: [nora], states: [state] })).toBe(long)
    expect(find(old.id)).toBe(old)
    expect(find(old.id, long.id)).toBe(long)
    expect(questionFor([old, long], old.id, { people: [nora], states: [state], among: new Set([long.id]) })).toBeUndefined()
  })
  it('never for an approval in a note', () => {
    expect(canSuggest({ ...noteToYou('news-liaison', 'Shall I push the branch?'), forYou: 'open', tool: 'pi' }, state, { ...nora, tool: 'pi' })).toBe(false)
  })
})
