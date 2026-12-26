// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Item, Outgoing, PersonState } from '../../src/shared/types.ts'
import { Tower } from '../../src/web/App.tsx'
import { closing, reply, towerState } from '../items.ts'

const states: PersonState[] = [{ personId: 'news-worker', status: 'idle', sessions: ['Rain'] }]
const tower = (...items: Item[]) => <Tower state={towerState({ items, states })} connected reload={async () => {}} />
const panel = () => within(screen.getByRole('complementary', { name: 'To you' }))
const click = (name: string) => userEvent.click(panel().getByRole('button', { name }))
const box = () => panel().getByRole<HTMLTextAreaElement>('combobox', { name: 'Message' })
const mine = (o: Partial<Outgoing> = {}, to = 'news-worker') => ({ ...reply(to, '@Sam W News Make it blue', { canEdit: true, ...o }), id: `u1:${to}` })
const fetched = vi.fn<(url: string, request: RequestInit) => Promise<Response>>()
beforeEach(() => { localStorage.clear(); fetched.mockReset().mockImplementation(async () => new Response(null, { status: 204 })); vi.stubGlobal('fetch', fetched) })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const calls = () => fetched.mock.calls.map(([url, { method }]) => `${method} ${url}`)

it('puts the text into the box, sends the new version, and gives back what was there', async () => {
  const { rerender } = render(tower(mine()))
  await userEvent.type(box(), 'Something else')
  await click('Edit')
  expect(calls()).toEqual(['PUT /api/messages/u1%3Anews-worker/edit'])
  rerender(tower(mine({ canEdit: undefined, editing: 'sent' })))
  expect(box().value).toBe('@Sam W News Make it blue')
  expect(panel().getByText(/Being edited\. Sam W News was asked to wait, but when busy may see it only after the current step/)).toBeTruthy()
  expect(panel().queryByRole('button', { name: 'Remove' })).toBeNull()
  await userEvent.type(box(), ' or green')
  await click('Send')
  expect(JSON.parse(String(fetched.mock.calls[1]![1].body))).toMatchObject({ text: '@Sam W News Make it blue or green', replaces: 'u1:news-worker' })
  expect(box().value).toBe('Something else')
})
it('keeps what is typed while the new version is sent, and offers no answers meanwhile', async () => {
  const asked = { ...closing('news-worker', 'Which colour?', { forYou: 'open' as const }), id: 'q1' }
  render(tower(asked, mine()))
  await click('Edit')
  expect(panel().queryByRole('button', { name: 'Answer' })).toBeNull()
  let done!: (r: Response) => void
  fetched.mockImplementationOnce(() => new Promise((r) => { done = r }))
  await click('Send')
  await userEvent.type(box(), ' and more')
  done(new Response(null, { status: 202 }))
  await vi.waitFor(() => expect(panel().queryByText(/You are editing/)).toBeNull())
  expect(box().value).toContain('and more')
})
it('says that the agent still has the old version when the new one did not arrive', () => {
  render(tower(mine({ edited: true, state: 'failed', reason: 'No.' })))
  expect(panel().getByText(/still has the old version/)).toBeTruthy()
  expect(panel().queryByRole('button', { name: 'Write again' })).toBeNull()
})
it('keeps the old one', async () => {
  const { rerender } = render(tower(mine()))
  await click('Edit')
  rerender(tower(mine({ canEdit: undefined, editing: 'read' })))
  expect(panel().getByText(/has read that a new version is coming/)).toBeTruthy()
  await click('Keep the old one')
  expect(calls()[1]).toBe('DELETE /api/messages/u1%3Anews-worker/edit')
  expect(box().value).toBe('')
})
it('says before you start who can’t be asked to wait', async () => {
  render(tower(mine({}, 'admin-worker')))
  await click('Edit')
  expect(fetched).not.toHaveBeenCalled()
  expect(panel().getByText(/Alex W Admin isn’t running, so EverTower can’t ask them to wait/)).toBeTruthy()
  await click('Edit anyway')
  expect(calls()).toHaveLength(1)
})
it('offers it only where it is possible, and shows what was edited', () => {
  render(tower(mine({ canEdit: undefined, edited: true })))
  expect(panel().queryByRole('button', { name: 'Edit' })).toBeNull()
  expect(panel().getByText('Edited.')).toBeTruthy()
})
it('can be continued after the text was lost, and says when it did not work', async () => {
  render(tower(mine({ canEdit: undefined, editing: 'untold' })))
  expect(panel().getByText(/couldn’t be asked to wait, and may act on the old version/)).toBeTruthy()
  fetched.mockResolvedValueOnce(Response.json({ message: 'Broken' }, { status: 500 }))
  await click('Keep the old one')
  expect(panel().getByRole('alert').textContent).toBe('Broken')
  await click('Continue editing')
  expect(box().value).toBe('@Sam W News Make it blue')
})
