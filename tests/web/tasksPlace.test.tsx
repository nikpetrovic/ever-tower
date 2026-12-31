// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Tower } from '../../src/web/App.tsx'
import { towerState } from '../items.ts'

const show = () => render(<Tower state={towerState({ queue: { tasks: [], holdUps: {} } })} connected reload={async () => {}} />)
const isOnTasks = () => screen.queryByRole('heading', { level: 1, name: 'Tasks' }) !== null
beforeEach(() => { localStorage.clear(); history.replaceState(null, '', '/') })
afterEach(cleanup)

it('opens Tasks as a page, and leaves it for a conversation', async () => {
  show()
  await userEvent.click(screen.getByRole('button', { name: 'Tasks' }))
  expect([isOnTasks(), location.hash, screen.queryByRole('dialog')]).toEqual([true, '#tasks', null])
  expect(screen.getByRole('button', { name: 'Tasks' }).getAttribute('aria-current')).toBe('true')
  expect(screen.getByRole('button', { name: 'Everything' }).getAttribute('aria-current')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Everything' }))
  expect([isOnTasks(), location.hash]).toEqual([false, ''])
})
it('is there again after a reload, and follows Back', () => {
  history.replaceState(null, '', '/#tasks?project=ever-news')
  show()
  expect(screen.getByRole('button', { name: /^ever-news/, expanded: true })).toBeTruthy()
  act(() => { history.replaceState(null, '', '/'); window.dispatchEvent(new PopStateEvent('popstate')) })
  expect(isOnTasks()).toBe(false)
})
it('goes to the top of the page, also when the browser answers with a promise', async () => {
  const scroll = vi.fn(async () => {})
  Object.assign(Element.prototype, { scrollIntoView: scroll })
  show()
  await userEvent.click(screen.getByRole('button', { name: 'Tasks' }))
  expect(scroll).toHaveBeenCalled()
  await userEvent.click(screen.getByRole('button', { name: 'Everything' }))
  expect(isOnTasks()).toBe(false)
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
})
