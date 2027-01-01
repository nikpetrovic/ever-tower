// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Conversation, PhoneTiming, SignalState } from '../../src/shared/types.ts'
import { Tower } from '../../src/web/App.tsx'
import { towerState } from '../items.ts'
import { pick } from './pick.ts'

const plans: Conversation = { id: 'c2', name: 'Plans', members: ['signal', 'news-worker'], updates: 'none' }
const calls: { method: string; url: string; body: unknown }[] = []
const tower = (timing: Partial<PhoneTiming>, status: SignalState['status'] = 'on') =>
  <Tower state={towerState({ signal: { status, undelivered: 0, timing: { when: 'auto', minutes: 10, isOpen: false, ...timing } }, conversations: [...towerState().conversations, plans] })} connected reload={async () => {}} />
const choice = () => within(within(screen.getByRole('complementary', { name: '' })).getByRole('group', { name: 'Messages to your phone' }))
const pressed = () => screen.getAllByRole('group', { name: 'Messages to your phone' }).map((g) => within(g).getAllByRole('button').find((b) => b.getAttribute('aria-pressed') === 'true')?.textContent)
const uses = () => calls.filter((c) => c.url === '/api/signal/used').length

beforeEach(() => {
  history.replaceState(null, '', '/')
  localStorage.clear()
  calls.length = 0
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ method: init?.method ?? 'GET', url, body: init?.body ? JSON.parse(init.body as string) : undefined })
    return new Response(null, { status: 204 })
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers() })

describe('messages to the phone', () => {
  it('are switched in the menu with one click, which also says what happens now', async () => {
    const { rerender } = render(tower({}))
    expect(pressed()).toEqual(['Automatic'])
    expect(screen.getByText('Quiet while you’re here')).toBeTruthy()
    await userEvent.click(choice().getByRole('button', { name: 'Always' }))
    expect(calls.find((c) => c.method === 'PUT')).toEqual({ method: 'PUT', url: '/api/signal/timing', body: { when: 'always', minutes: 10 } })
    rerender(tower({ when: 'always', isOpen: true }))
    expect(pressed()).toEqual(['Always'])
    expect(screen.getByText('Gets your messages now')).toBeTruthy()
    rerender(tower({ when: 'never' }))
    expect(screen.getByText('Gets no messages')).toBeTruthy()
  })
  it('have their minutes in the settings', async () => {
    render(tower({}))
    await userEvent.click(screen.getByRole('button', { name: /^Settings/ }))
    const field = within(screen.getByRole('region', { name: 'Signal' })).getByRole('combobox', { name: 'Minutes without using this page' })
    await pick(field, '30 minutes')
    expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({ when: 'auto', minutes: 30 })
  })
  it('aren’t offered without a phone', () => {
    render(tower({}, 'off'))
    expect(screen.queryByRole('group', { name: 'Messages to your phone' })).toBeNull()
  })
  it('are explained above the text box', async () => {
    const { rerender } = render(tower({}))
    await userEvent.click(screen.getByRole('button', { name: /^Plans/ }))
    expect(screen.getByText('What is said here goes to your phone when you haven’t used this page for 10 minutes.')).toBeTruthy()
    rerender(tower({ isOpen: true }))
    expect(screen.getByText('What is said here also goes to your phone, through Signal.')).toBeTruthy()
    rerender(tower({ when: 'never' }))
    expect(screen.getByText('What is said here only goes to your phone after you write from it.')).toBeTruthy()
  })
  it('say so when the change did not work', async () => {
    render(tower({}))
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('x') }))
    await userEvent.click(choice().getByRole('button', { name: 'Never' }))
    expect(screen.getByRole('alert')).toBeTruthy()
  })
})

describe('using the page', () => {
  it('is reported for clicks, keys and scrolling, but not each time', () => {
    vi.useFakeTimers()
    render(tower({}))
    expect(uses()).toBe(0)
    fireEvent.keyDown(document.body, { key: 'a' })
    fireEvent.pointerDown(document.body)
    fireEvent.wheel(document.body)
    expect(uses()).toBe(1)
    vi.advanceTimersByTime(20_000)
    fireEvent.wheel(document.body)
    expect(uses()).toBe(2)
  })
  it('is reported at once when messages are going to the phone', () => {
    vi.useFakeTimers()
    const { rerender } = render(tower({}))
    fireEvent.pointerDown(document.body)
    rerender(tower({ isOpen: true }))
    vi.advanceTimersByTime(2000)
    fireEvent.pointerDown(document.body)
    expect(uses()).toBe(2)
  })
  it('is not reported without a phone', () => {
    render(tower({}, 'off'))
    fireEvent.pointerDown(document.body)
    expect(uses()).toBe(0)
  })
})
