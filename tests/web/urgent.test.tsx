// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PersonState } from '../../src/shared/types.ts'
import { Tower } from '../../src/web/App.tsx'
import { reply, towerState, update } from '../items.ts'

const states: PersonState[] = [
  { personId: 'admin-worker', status: 'working', sessions: ['Fix login'] },
  { personId: 'admin-liaison', status: 'offline', sessions: [] },
  { personId: 'news-liaison', status: 'idle', sessions: ['ever-news-liaison'] },
  { personId: 'news-worker', status: 'working', sessions: ['Build widgets', 'Fix rain'] },
]
const show = (items = [update('admin-worker', 'Building the login page.')]) =>
  render(<Tower state={towerState({ states, items })} connected reload={async () => {}} />)
const panel = () => within(screen.getByRole('complementary', { name: 'To you' }))
const box = () => panel().getByRole<HTMLTextAreaElement>('combobox', { name: 'Message' })
const dialog = () => within(screen.getByRole('dialog', { name: 'Interrupt agents?' }))
const interrupt = () => dialog().getByRole<HTMLButtonElement>('button', { name: /^Interrupt/ })
const agent = (name: string) => dialog().getByRole<HTMLInputElement>('checkbox', { name: new RegExp(name) })
const fetched = vi.fn<typeof fetch>()
const write = async (text: string) => {
  await userEvent.type(box(), text)
  await userEvent.click(panel().getByRole('checkbox', { name: 'Urgent' }))
  await userEvent.click(panel().getByRole('button', { name: 'Send…' }))
}

beforeEach(() => { localStorage.clear(); fetched.mockReset().mockImplementation(async () => new Response(null, { status: 202 })); vi.stubGlobal('fetch', fetched) })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('urgent messages', () => {
  it('send nothing before you confirm, and show the exact text and every running agent', async () => {
    show()
    await write('@nora{Enter}stop the weather work')
    expect(fetched).not.toHaveBeenCalled()
    expect(dialog().getByText('@Nora L News stop the weather work')).toBeTruthy()
    expect(dialog().getAllByRole('checkbox').map((c) => c.getAttribute('aria-label'))).toEqual(['Alex W Admin', 'Nora L News', 'Sam W News'])
    expect(dialog().getByText(/Working\. Last: Building the login page\./)).toBeTruthy()
    expect(dialog().getByText(/Not running: Robin L Admin/)).toBeTruthy()
  })
  it('wake only someone who is tagged', async () => {
    const asleep = { sessionId: 's-old', name: 'ever-admin-liaison', lastUsed: '2026-01-02T10:00:00.000Z' }
    render(<Tower state={towerState({ states: states.map((s) => (s.personId === 'admin-liaison' ? { ...s, asleep } : s)) })} connected reload={async () => {}} />)
    await write('@robin{Enter}stop')
    expect(agent('Robin').checked).toBe(true)
    expect(dialog().getByText('Offline. This wakes them up.')).toBeTruthy()
    await userEvent.click(interrupt())
    expect(JSON.parse(String(fetched.mock.calls[0]![1]!.body)).to).toEqual([{ personId: 'admin-liaison', session: 'ever-admin-liaison', wake: 's-old' }])
  })
  it('are never confirmed by pressing Enter twice', async () => {
    show()
    await userEvent.type(box(), '@nora{Enter}stop')
    await userEvent.click(panel().getByRole('checkbox', { name: 'Urgent' }))
    await userEvent.click(box())
    await userEvent.keyboard('{Enter}{Enter}')
    expect(interrupt()).toBeTruthy()
    expect(fetched).not.toHaveBeenCalled()
  })
  it('tick only the agents you tagged, and go to the ticked ones only', async () => {
    show()
    await write('@nora{Enter}stop')
    expect([agent('Alex').checked, agent('Nora').checked, agent('Sam').checked]).toEqual([false, true, false])
    await userEvent.click(agent('Alex'))
    await userEvent.click(agent('Nora'))
    expect(interrupt().textContent).toBe('Interrupt 1 agent')
    await userEvent.click(interrupt())
    expect(JSON.parse(String(fetched.mock.calls[0]![1]!.body))).toMatchObject({ urgent: true, text: '@Nora L News stop', to: [{ personId: 'admin-worker', session: 'Fix login' }] })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(box().value).toBe('')
    expect(panel().getByRole<HTMLInputElement>('checkbox', { name: 'Urgent' }).checked).toBe(false)
  })
  it('can be written without a tag, but need at least one ticked agent', async () => {
    show()
    await write('stop')
    expect(interrupt().disabled).toBe(true)
    await userEvent.click(agent('Nora'))
    expect(interrupt().disabled).toBe(false)
  })
  it('tick everyone running with @all', async () => {
    show()
    await write('@all stop')
    expect([agent('Alex').checked, agent('Nora').checked, agent('Sam').checked]).toEqual([true, true, true])
    await userEvent.selectOptions(dialog().getByRole('combobox', { name: 'Session of Sam W News' }), 'Fix rain')
    await userEvent.click(interrupt())
    expect(JSON.parse(String(fetched.mock.calls[0]![1]!.body))).toMatchObject({ urgent: true, audience: 'all' })
  })
  it('ask which session when a person has two', async () => {
    show()
    await write('stop')
    await userEvent.click(agent('Sam'))
    expect(interrupt().disabled).toBe(true)
    await userEvent.selectOptions(dialog().getByRole('combobox', { name: 'Session of Sam W News' }), 'Fix rain')
    expect(interrupt().disabled).toBe(false)
  })
  it.each(['Cancel', 'Escape'])('send nothing and keep the text after %s', async (way) => {
    show()
    await write('@nora{Enter}stop')
    if (way === 'Escape') await userEvent.keyboard('{Escape}')
    else await userEvent.click(dialog().getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(fetched).not.toHaveBeenCalled()
    expect(box().value).toBe('@Nora L News stop')
  })
  it('warn about a password in the same dialog', async () => {
    show()
    await write('@nora{Enter}password: abc12345678')
    expect(dialog().getByText(/looks like it contains a password or key/)).toBeTruthy()
  })
  it('keep the dialog open and say why when sending fails', async () => {
    fetched.mockImplementation(async () => new Response(JSON.stringify({ message: 'Nora L News is not running.' }), { status: 409 }))
    show()
    await write('@nora{Enter}stop')
    await userEvent.click(interrupt())
    expect(dialog().getByRole('alert').textContent).toBe('Nora L News is not running.')
  })
  it('are marked in the list and the panel', () => {
    show([reply('news-liaison', 'Stop', { urgent: true })])
    expect(screen.getAllByText('Urgent', { selector: '.label' })).toHaveLength(2)
  })
})
