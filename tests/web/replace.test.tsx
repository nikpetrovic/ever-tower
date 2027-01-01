// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CONFIRMED } from '../../src/shared/replacement.ts'
import type { TowerState } from '../../src/shared/types.ts'
import { Tower } from '../../src/web/App.tsx'
import { towerState } from '../items.ts'

const fetched = vi.fn()
const reload = vi.fn(async () => {})
const show = (o: Partial<TowerState> = {}) => render(<Tower state={towerState({ replacements: [], ...o })} connected reload={reload} />)
const sam = { personId: 'news-worker', status: 'idle' as const, sessions: ['news'] }
beforeEach(() => {
  localStorage.clear()
  reload.mockClear()
  fetched.mockReset().mockImplementation(async () => new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', fetched)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const openDialog = async () => {
  await userEvent.click(within(document.querySelector<HTMLElement>('.sidebar')!).getByRole('button', { name: /^Nora L News/ }))
  await userEvent.click(screen.getByRole('button', { name: 'Replace' }))
  return within(screen.getByRole('dialog', { name: 'Replace agents' }))
}
const choose = async (dialog: ReturnType<typeof within>, name: RegExp) => {
  await userEvent.click(dialog.getByLabelText('Who takes over?'))
  await userEvent.click(screen.getByRole('option', { name }))
}

describe('replacing agents', () => {
  it('sends nothing before the user has seen who is told, and in which words', async () => {
    show({ states: [sam] })
    const dialog = await openDialog()
    const confirm = dialog.getByRole('button', { name: 'Confirm and tell everyone' })
    expect(confirm.hasAttribute('disabled')).toBe(true)
    await userEvent.click(dialog.getByRole('button', { name: /^Robin L Admin/ }))
    await choose(dialog, /^Alex W Admin/)
    expect(dialog.getByText(new RegExp(`^${CONFIRMED}: Alex W Admin \\(worker\\) takes over the work of .*Nora L News`)).textContent).toContain('send them nothing')
    expect(dialog.getByText(/Sam W News gets this message in your name/)).toBeTruthy()
    expect(dialog.getByText(/aren’t running, so there will be no handover/)).toBeTruthy()
    expect(fetched).not.toHaveBeenCalled()
    await userEvent.click(confirm)
    const [url, init] = fetched.mock.calls[0]!
    expect([url, init.method]).toEqual(['/api/replacements', 'POST'])
    const body = JSON.parse(init.body)
    expect({ ...body, leaving: body.leaving.toSorted() }).toEqual({ leaving: ['admin-liaison', 'news-liaison'], successor: 'admin-worker', told: ['news-worker'] })
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  it('warns when a project is left without its worker, and shows why it wasn’t possible', async () => {
    fetched.mockImplementation(async () => new Response(JSON.stringify({ message: 'The team has changed.' }), { status: 409 }))
    show()
    const dialog = await openDialog()
    await userEvent.click(dialog.getByRole('button', { name: /^Sam W News/ }))
    await choose(dialog, /^Alex W Admin/)
    expect(dialog.getByText(/ever-news then has no worker/)).toBeTruthy()
    await userEvent.click(dialog.getByRole('button', { name: 'Confirm and tell everyone' }))
    expect((await dialog.findByRole('alert')).textContent).toBe('The team has changed.')
  })
  it('shows what it waits for, and can be called off until then', async () => {
    const replacement = { id: 'r1', leaving: ['news-liaison', 'admin-liaison'], successor: 'admin-worker', at: '2027-01-01T12:00:00Z', stage: 'handover' as const, waiting: ['admin-liaison'] }
    const { rerender } = show({ replacements: [replacement] })
    expect(screen.getByText(/as soon as Robin L Admin has written a handover/)).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Call it off' }))
    expect(fetched.mock.calls[0]![0]).toBe('/api/replacements/r1')
    reload.mockClear()
    rerender(<Tower state={towerState({ replacements: [{ ...replacement, stage: 'news', waiting: ['news-worker'] }] })} connected reload={reload} />)
    expect(screen.getByText(/Sam W News will be told when they are running/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Call it off' })).toBeNull()
    expect(reload).toHaveBeenCalled()
  })
})
