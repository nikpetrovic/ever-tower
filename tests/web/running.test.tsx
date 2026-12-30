// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RunningAgent, TowerState } from '../../src/shared/types.ts'
import { Tower } from '../../src/web/App.tsx'
import { testConfig } from '../config.ts'
import { choicesFor, towerState } from '../items.ts'

const goal: RunningAgent = { sessionId: 't1', name: 'Project goal', project: 'ever-tower', path: '/x/ever-tower', status: 'working' }
const book: RunningAgent = { sessionId: 'b1', name: 'pi session', project: 'book', path: '/x/book', status: 'idle', tool: 'pi' }
const reload = vi.fn(async () => {})
const show = (o: Partial<TowerState> = {}) => render(<Tower state={towerState(o)} connected reload={reload} />)
const click = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }))
const dialog = () => within(screen.getByRole('dialog', { name: 'Agent details' }))
const nameBox = () => dialog().getByLabelText<HTMLInputElement>('Name')
let fetched: ReturnType<typeof vi.fn<(url: string, request: RequestInit) => Promise<Response>>>
beforeEach(() => {
  localStorage.clear()
  reload.mockClear()
  fetched = vi.fn(async (url: string) => (url.startsWith('/api/sessions/') ? Response.json(choicesFor(url.endsWith('t1') ? goal : book)) : Response.json({ id: 'leo' }, { status: 201 })))
  vi.stubGlobal('fetch', fetched)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('new agents', () => {
  it('are announced until you have looked at them, also after a reload', async () => {
    show({ running: [goal, book] })
    await click('2 new agents')
    expect(dialog().getByText('Project goal')).toBeTruthy()
    await userEvent.keyboard('{Escape}')
    await click('1 new agent')
    expect(dialog().getByText('pi session')).toBeTruthy()
    await userEvent.click(dialog().getByRole('button', { name: 'Not now' }))
    expect(screen.queryByRole('button', { name: /new agent/ })).toBeNull()
    cleanup()
    show({ running: [goal, book] })
    expect(screen.queryByRole('button', { name: /new agent/ })).toBeNull()
    expect(screen.getByRole('heading', { name: 'Also running' })).toBeTruthy()
    await click(/^Project goal/)
    expect(dialog().getByText('/x/ever-tower')).toBeTruthy()
  })
  it('are announced in the windows too', async () => {
    show({ running: [goal] })
    await click('Windows')
    expect(screen.getByRole('button', { name: '1 new agent' })).toBeTruthy()
  })
  it('take no space when there are none', () => {
    show()
    expect(screen.queryByRole('heading', { name: 'Also running' })).toBeNull()
  })
  it('get a name and a matching photo, which you can change', async () => {
    show({ running: [goal] })
    await click('1 new agent')
    expect(nameBox().value).toBe('Leo W Tower')
    expect(dialog().getAllByRole('radio')).toHaveLength(6)
    await userEvent.click(dialog().getByRole('radio', { name: 'Ben' }))
    expect(nameBox().value).toBe('Ben W Tower')
    const role = dialog().getByLabelText<HTMLSelectElement>('Role')
    await vi.waitFor(() => expect(role.disabled).toBe(false))
    await userEvent.selectOptions(role, 'writer')
    expect(nameBox().value).toBe('Ben W Tower')
    await userEvent.click(dialog().getByRole('radio', { name: 'Emma' }))
    expect(nameBox().value).toBe('Emma W Tower')
    await userEvent.selectOptions(role, 'worker')
    expect(dialog().queryByRole('radio', { name: 'Emma' })).toBeNull()
    expect(nameBox().value).toBe('Leo W Tower')
    await userEvent.clear(nameBox())
    await userEvent.type(nameBox(), 'My helper')
    await userEvent.click(dialog().getByRole('radio', { name: 'Tom' }))
    expect(nameBox().value).toBe('My helper')
    await userEvent.click(dialog().getByRole('button', { name: 'Add to EverTower' }))
    const [, request] = fetched.mock.calls.find(([url]) => url === '/api/people')!
    expect(JSON.parse(String(request.body))).toEqual({ sessionId: 't1', name: 'My helper', role: 'worker', photo: '/faces/tom.jpg' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(reload).toHaveBeenCalled()
  })
  it('say why they could not be added, and stay open when the agent stops', async () => {
    fetched.mockImplementation(async (url) => (url.startsWith('/api/sessions/') ? Response.json(choicesFor(goal)) : Response.json({ message: 'This agent is no longer running' }, { status: 404 })))
    const { rerender } = show({ running: [goal] })
    await click('1 new agent')
    rerender(<Tower state={towerState()} connected reload={reload} />)
    await vi.waitFor(() => expect(dialog().getByRole<HTMLButtonElement>('button', { name: 'Add to EverTower' }).disabled).toBe(false))
    await userEvent.click(dialog().getByRole('button', { name: 'Add to EverTower' }))
    expect(dialog().getByRole('alert').textContent).toMatch(/no longer running/)
  })
})

it('someone you added can be removed again, others can’t', async () => {
  const leo = { id: 'leo', repo: 'ever-tower', role: 'worker', name: 'Leo W Tower', photo: '/faces/leo.jpg', added: true as const }
  fetched.mockImplementation(async () => new Response(null, { status: 204 }))
  show({ people: [...testConfig.people, leo] })
  await click(/^Sam W News/)
  expect(screen.queryByRole('button', { name: 'Remove from EverTower' })).toBeNull()
  await click(/^Leo W Tower/)
  await click('Remove from EverTower')
  expect(fetched.mock.calls[0]).toMatchObject(['/api/people/leo', { method: 'DELETE' }])
  expect(reload).toHaveBeenCalled()
  expect(screen.queryByRole('complementary', { name: /^Profile/ })).toBeNull()
})
it('shows who it will be: the chosen photo in large, with the name and the role', async () => {
  show({ running: [goal] })
  await click('1 new agent')
  const photos = await dialog().findAllByRole<HTMLInputElement>('radio')
  const card = within(dialog().getByRole('region', { name: 'Person' }))
  const large = () => card.getAllByRole('presentation')[0]!.getAttribute('src')
  const other = photos.find((p) => !p.checked)!
  await userEvent.click(other)
  expect(large()).toBe(other.parentElement!.querySelector('img')!.getAttribute('src'))
  await userEvent.clear(nameBox())
  expect(card.getByText('No name yet')).toBeTruthy()
  await userEvent.type(nameBox(), 'Otto Tower')
  expect(card.getByText('Otto Tower')).toBeTruthy()
  expect(card.getByText('ever-tower worker')).toBeTruthy()
})
it('offers an own photo, and nothing that would use credits', async () => {
  show({ running: [goal] })
  await click('1 new agent')
  expect(await dialog().findByLabelText('Use your own photo')).toBeTruthy()
  expect(dialog().queryByRole('button', { name: /new photos/ })).toBeNull()
})
