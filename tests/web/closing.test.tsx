// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Console, Item, PersonState } from '../../src/shared/types.ts'
import { Tower } from '../../src/web/App.tsx'
import { piConfig } from '../config.ts'
import { closing, item, towerState } from '../items.ts'

const open = (text: string, o = {}) => closing('news-worker', text, { forYou: 'open', ...o })
const at = (o: Partial<Console> = {}): PersonState => ({ personId: 'news-worker', status: 'idle', sessions: ['Other', 'Rain'], consoles: [{ name: 'Other', status: 'idle', attachId: null, sessionId: 'x' }, { name: 'Rain', status: 'idle', attachId: null, sessionId: 'news-worker-session', ...o }] })
const show = (items: Item[], state = at()) => render(<Tower state={towerState({ items, states: [state] })} connected reload={async () => {}} />)
const panel = () => within(screen.getByRole('complementary', { name: 'To you' }))

describe('closing replies in the panel', () => {
  beforeEach(() => localStorage.clear())
  afterEach(cleanup)

  it('are all in the panel, and only open questions are counted', () => {
    show([closing('news-worker', 'All built.'), closing('news-worker', 'Old question?', { forYou: 'replaced' }), closing('news-worker', 'Answered question?', { forYou: 'done' }), open('Which colour?')])
    for (const text of ['All built.', 'Old question?', 'Answered question?', 'Which colour?']) expect(panel().getByText(text)).toBeTruthy()
    expect(panel().getByText('Answered')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'To you (1)' })).toBeTruthy()
  })
  it('are in the main section from the start, in every view, until you turn them off', async () => {
    const both = () => render(<Tower state={towerState({ items: [item({ text: 'Between agents' }), closing('admin-worker', 'All done.')], conversations: [{ id: 'everything', name: 'Everything', members: 'all', updates: 'with' }, { id: 'team-ever-admin', name: 'Team', members: ['admin-worker', 'admin-liaison'], updates: 'with' }] })} connected reload={async () => {}} />)
    const main = () => within(screen.getByRole('main'))
    const click = (name: string) => userEvent.click(main().getByRole('button', { name }))
    const { unmount } = both()
    expect(main().getByText('All done.')).toBeTruthy()
    await click('Lanes')
    expect(main().getByText('All done.')).toBeTruthy()
    await click('Windows')
    expect(main().getByText('All done.')).toBeTruthy()
    await click('List')
    await click('Closing replies')
    expect(main().queryByText('All done.')).toBeNull()
    expect(main().getByText('Between agents')).toBeTruthy()
    unmount()
    both()
    expect(main().queryByText('All done.')).toBeNull()
    expect(main().getByRole('button', { name: 'Closing replies' }).getAttribute('aria-pressed')).toBe('false')
    // "To you" always has them, and "Show in list" turns them on again.
    await userEvent.click(panel().getByRole('button', { name: 'Show in list' }))
    expect(main().getByText('All done.')).toBeTruthy()
  })
  it('say that an answer here is enough', () => {
    show([open('Which colour?')])
    expect(panel().getByText('You can answer here')).toBeTruthy()
  })
  it('send you to the console for approvals, and say which one it is', () => {
    show([open('Should I commit and merge it?')], at({ attachId: 'ab12' }))
    expect(panel().getByText('Answer in the console')).toBeTruthy()
    expect(panel().getByText(/Only there can you approve: commit, merge/)).toBeTruthy()
    expect(panel().getByText('claude attach ab12')).toBeTruthy()
  })
  it('name the window of a session in its own terminal', () => {
    show([open('Which colour?\n\nShould I merge it?')])
    expect(panel().getByText('Here, and in the console')).toBeTruthy()
    expect(panel().getByText(/terminal window “Rain”/)).toBeTruthy()
  })
  it('say how to open a closed session again', () => {
    show([open('Which colour?', { sessionId: 'ab-12' })])
    expect(panel().getByText('claude --resume ab-12')).toBeTruthy()
  })
  it('stay out of the panel when they are for nobody, but not out of the feed', async () => {
    show([{ ...open('Answered ever-admin.'), forYou: null, to: null, from: { type: 'person', personId: 'news-liaison' } }])
    expect(panel().queryByText('Answered ever-admin.')).toBeNull()
    expect(within(screen.getByRole('main')).getByText('Answered ever-admin.')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Liaisons' }))
    expect(within(screen.getByRole('main')).getByText('Answered ever-admin.')).toBeTruthy()
  })
  it('say that an answer wakes the agent', () => {
    const asleep = { sessionId: 'ab-12', name: 'Rain', lastUsed: '2026-01-02T10:00:00.000Z' }
    render(<Tower state={towerState({ items: [open('Which colour?', { sessionId: 'ab-12' })], states: [{ personId: 'news-worker', status: 'offline', sessions: [], consoles: [], asleep }] })} connected reload={async () => {}} />)
    expect(panel().getByText('You can answer here')).toBeTruthy()
    expect(panel().getByText('Sam W News is offline. Your answer wakes them up.')).toBeTruthy()
  })
  it('answer the session that asked, and repeat the advice while you write', async () => {
    show([open('Which size? Should I merge it?')])
    await userEvent.click(panel().getByRole('button', { name: 'Answer' }))
    const form = within(screen.getByRole('form', { name: 'Write to the agents' }))
    expect(form.getByText('Here, and in the console')).toBeTruthy()
    expect(form.getByRole<HTMLSelectElement>('combobox', { name: 'Session of Sam W News' }).value).toBe('Rain')
  })
})

describe('closing replies from pi', () => {
  afterEach(cleanup)
  const showPi = (consoles: Console[]) => {
    const states = [{ personId: 'max', status: 'idle' as const, sessions: consoles.map((c) => c.name), consoles }]
    render(<Tower state={towerState({ people: piConfig.people, states, items: [closing('max', 'Should I merge it?', { forYou: 'open', sessionId: '01a2-b3', tool: 'pi' })] })} connected reload={async () => {}} />)
  }
  it('can be approved here', () => {
    showPi([{ name: 'Logo', status: 'idle', attachId: null, sessionId: '01a2-b3' }])
    expect(panel().getByText('You can answer here')).toBeTruthy()
  })
  it('show how to open a closed session again', () => {
    showPi([])
    expect(panel().getByText('pi --session 01a2-b3')).toBeTruthy()
  })
})
