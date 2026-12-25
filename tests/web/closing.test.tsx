// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Console, Item, PersonState } from '../../src/shared/types.ts'
import { Tower } from '../../src/web/App.tsx'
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
  it('are in the main window only when asked for', async () => {
    show([closing('news-worker', 'All built.'), item({ text: 'Between agents' })])
    expect(screen.getAllByRole('article')).toHaveLength(1)
    expect(screen.queryByRole('button', { name: 'Closing replies' })).toBeNull()
    await userEvent.click(panel().getByRole('button', { name: 'Show in list' }))
    expect(screen.getAllByRole('article')).toHaveLength(2)
    await userEvent.click(screen.getByRole('button', { name: 'Closing replies' }))
    expect(screen.getAllByRole('article')).toHaveLength(1)
    expect(screen.queryByRole('button', { name: 'Closing replies' })).toBeNull()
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
  it('answer the session that asked, and repeat the advice while you write', async () => {
    show([open('Should I merge it?')])
    await userEvent.click(panel().getByRole('button', { name: 'Answer' }))
    const form = within(screen.getByRole('form', { name: 'Write to the agents' }))
    expect(form.getByText('Answer in the console')).toBeTruthy()
    expect(form.getByRole<HTMLSelectElement>('combobox', { name: 'Session of Sam W News' }).value).toBe('Rain')
  })
})
