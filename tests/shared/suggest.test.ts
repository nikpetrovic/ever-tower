import { describe, expect, it } from 'vitest'
import { canSuggest } from '../../src/shared/suggest.ts'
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
  it('never for something that isn’t shown in full', () => {
    expect(can(`I changed the plan. ${'More about it. '.repeat(20)}\n\nShall I do this?`, 'pi')).toBe(false)
    expect(can(`I changed the plan. ${'More about it. '.repeat(20)}\n\nShall I start with ${'a very long list of things '.repeat(8)}?`, 'pi')).toBe(false)
  })
  it('never for an approval in a note', () => {
    expect(canSuggest({ ...noteToYou('news-liaison', 'Shall I push the branch?'), forYou: 'open', tool: 'pi' }, state, { ...nora, tool: 'pi' })).toBe(false)
  })
})
