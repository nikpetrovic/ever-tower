// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Conversation, SignalState, TowerState } from '../../src/shared/types.ts'
import { Tower } from '../../src/web/App.tsx'
import { closing, item, reply, towerState } from '../items.ts'

const on: SignalState = { status: 'on', account: '+1000', undelivered: 0 }
const phone: Conversation = { id: 'c1', name: 'Phone', members: ['signal'], updates: 'none' }
const plans: Conversation = { id: 'c2', name: 'Plans', members: ['signal', 'news-liaison', 'news-worker'], updates: 'none' }
const calls: { method: string; url: string; body: unknown }[] = []
const show = (o: Partial<TowerState> = {}, chats: Conversation[] = []) => {
  const state = towerState({ signal: on, ...o })
  return render(<Tower state={{ ...state, conversations: [...state.conversations, ...chats] }} connected reload={async () => {}} />)
}
const click = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }))
const openSignal = async (name: string) => { await click(/^Settings/); await click(name) }

beforeEach(() => {
  history.replaceState(null, '', '/')
  localStorage.clear()
  calls.length = 0
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ method: init?.method ?? 'GET', url, body: init?.body ? JSON.parse(init.body as string) : undefined })
    return new Response(JSON.stringify({ ...phone, id: 'new' }), { status: 200 })
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('connecting', () => {
  it('explains what leaves the computer before it starts', async () => {
    show({ signal: { status: 'off', undelivered: 0 } })
    expect(screen.queryByText('Your phone')).toBeNull()
    await openSignal('Connect Signal')
    const dialog = within(screen.getByRole('dialog', { name: 'Signal' }))
    expect(dialog.getByText(/Everything else stays on this computer/)).toBeTruthy()
    await userEvent.click(dialog.getByRole('button', { name: 'Connect Signal' }))
    expect(calls.at(-1)).toEqual({ method: 'POST', url: '/api/signal', body: {} })
  })
  it.each([['program', 'Not installed', /isn’t installed/], ['number', 'No number yet', /has no phone number/]] as const)('says when there is no %s, and offers no code', async (missing, note, text) => {
    show({ signal: { status: 'off', missing, undelivered: 0 } })
    await click(/^Settings/)
    expect(screen.getByRole('region', { name: 'Signal' }).textContent).toContain(note)
    await click('Connect Signal')
    const dialog = within(screen.getByRole('dialog', { name: 'Signal' }))
    expect(dialog.getByText(text)).toBeTruthy()
    expect(dialog.getByRole('link', { name: /installation guide/i }).getAttribute('href')).toBe('/guide/index.html#signal')
    expect(dialog.queryByRole('button', { name: 'Connect Signal' })).toBeNull()
    calls.length = 0
    await userEvent.click(dialog.getByRole('button', { name: 'Check again' }))
    expect(calls).toEqual([{ method: 'POST', url: '/api/signal/check', body: undefined }])
  })
  it('looks again when the window opens, but not while connected', async () => {
    show({ signal: { status: 'off', undelivered: 0 } })
    await openSignal('Connect Signal')
    expect(calls).toEqual([{ method: 'POST', url: '/api/signal/check', body: undefined }])
    cleanup()
    calls.length = 0
    show()
    history.replaceState(null, '', '/')
    cleanup()
    show()
    await openSignal('Manage Signal')
    expect(calls).toEqual([])
  })
  it('shows the number and the code', async () => {
    show({ signal: { status: 'pairing', account: '+1000', code: '123456', until: '2026-01-02T10:00:00.000Z', undelivered: 0 } })
    await openSignal('Manage Signal')
    expect(screen.getByLabelText('Code').textContent).toBe('123456')
    expect(screen.getByText('+1000')).toBeTruthy()
    await click('Cancel')
    expect(calls).toEqual([{ method: 'DELETE', url: '/api/signal', body: undefined }])
  })
  it('lets the user choose a number, and says what went wrong', async () => {
    show({ signal: { status: 'off', accounts: ['+1', '+2'], problem: 'The code is no longer valid.', undelivered: 0 } })
    await openSignal('Connect Signal')
    expect(screen.getByText(/no longer valid/)).toBeTruthy()
    await click('+2')
    expect(calls.at(-1)!.body).toEqual({ account: '+2' })
  })
})

describe('conversations', () => {
  it('can be with only Signal', async () => {
    show()
    await click('+ New conversation')
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^Signal/ }))
    await click('Create conversation')
    expect(calls[0]).toMatchObject({ url: '/api/conversations', body: { name: 'Signal', members: ['signal'] } })
  })
  it('say what leaves the computer, and that Signal moves', async () => {
    show({}, [plans])
    await click('+ New conversation')
    const dialog = within(screen.getByRole('dialog'))
    await userEvent.click(dialog.getByRole('button', { name: /^Signal/ }))
    await userEvent.click(dialog.getByRole('button', { name: /Nora L News/ }))
    expect(dialog.getByText(/leave this computer through Signal/)).toBeTruthy()
    expect(dialog.getByText(/Signal is in “Plans” now/)).toBeTruthy()
  })
  it('don’t offer Signal while it isn’t connected', async () => {
    show({ signal: { status: 'changed', undelivered: 0 } })
    await click('+ New conversation')
    expect(within(screen.getByRole('dialog')).queryByRole('button', { name: /^Signal/ })).toBeNull()
  })
  it('with only Signal send to the phone', async () => {
    const base = { kind: 'within' as const, via: 'reply' as const, chat: 'c1' }
    show({ items: [
      item({ ...base, id: 'signal:page:1', from: { type: 'you' }, to: { type: 'outside', name: 'Signal' }, text: 'Buy milk', outgoing: { state: 'sent', reason: null, urgent: false, answers: null } }),
      item({ ...base, id: 'signal:phone:2', from: { type: 'outside', name: 'Signal' }, to: { type: 'you' }, text: 'Done' }),
    ] }, [phone])
    await click(/^Phone/)
    expect(document.querySelector('.note.mine')!.textContent).toMatch(/You.*Sent.*Buy milk/)
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull()
    await userEvent.type(screen.getByLabelText('Message'), 'Bread too{Enter}')
    await waitFor(() => expect(calls[0]).toMatchObject({ url: '/api/signal/messages', body: { chat: 'c1', text: 'Bread too' } }))
    expect((screen.getByLabelText('Message') as HTMLTextAreaElement).value).toBe('')
  })
  it('with only Signal offer to send again what is missing', async () => {
    show({ signal: { ...on, undelivered: 1 } }, [phone])
    await click(/^Phone/)
    await click('Send again')
    expect(calls).toEqual([{ method: 'POST', url: '/api/signal/again', body: undefined }])
  })
  it('keep the text when it can’t be sent', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ message: 'Connect Signal first.' }), { status: 409 })))
    show({}, [phone])
    await click(/^Phone/)
    await userEvent.type(screen.getByLabelText('Message'), 'Bread{Enter}')
    expect((await screen.findByRole('alert')).textContent).toBe('Connect Signal first.')
    expect((screen.getByLabelText('Message') as HTMLTextAreaElement).value).toBe('Bread')
  })
  it('with agents say that the phone gets everything, and mark what came from it', async () => {
    show({ signal: { ...on, undelivered: 2 }, items: [
      { ...reply('news-worker', 'Go on'), id: 'signal-5:news-worker', chat: 'c2', outgoing: { state: 'read', reason: null, urgent: false, answers: null, viaSignal: true } },
      closing('news-worker', 'Done', { chat: 'c2' }),
    ] }, [plans])
    await click(/^Plans/)
    expect(screen.getByText(/also goes to your phone/)).toBeTruthy()
    expect(document.querySelector('.note.mine')!.textContent).toContain('From Signal.')
    expect(screen.getByText(/2 messages may not have reached/)).toBeTruthy()
    await click('Send again')
    expect(calls).toEqual([{ method: 'POST', url: '/api/signal/again', body: undefined }])
  })
  it('say when nothing goes to the phone', async () => {
    show({ signal: { status: 'changed', undelivered: 0 } }, [plans])
    await click(/^Plans/)
    expect(screen.getByText(/nothing goes to your phone/)).toBeTruthy()
  })
})
