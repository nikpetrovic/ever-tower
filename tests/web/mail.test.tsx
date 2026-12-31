// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { useState } from 'react'
import { mailNote, MailSwitch } from '../../src/web/MailSwitch.tsx'
import { Profile } from '../../src/web/Profile.tsx'
import { RoleFields } from '../../src/web/RoleFields.tsx'
import type { RoleContent } from '../../src/shared/imports.ts'
import { testConfig } from '../config.ts'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('pauses and continues, and says who has reached the limit', async () => {
  const fetched = vi.fn(async (_url: string, _init: RequestInit) => new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', fetched)
  const view = render(<MailSwitch mail={{ paused: false, limited: ['Alex and Sam'], cant: {} }} />)
  expect(screen.getByRole('status').textContent).toMatch(/Alex and Sam.*stopped them/)
  await userEvent.click(screen.getByRole('switch', { name: 'Messages between agents', checked: true }))
  expect(fetched).toHaveBeenLastCalledWith('/api/mail', expect.objectContaining({ method: 'PUT', body: '{"paused":true}' }))
  view.rerender(<MailSwitch mail={{ paused: true, limited: [], cant: {} }} />)
  view.rerender(<MailSwitch mail={{ paused: true, alarm: 'It was changed.', limited: [], cant: {} }} />)
  expect(screen.getByRole('alert').textContent).toBe('It was changed.')
  view.rerender(<MailSwitch mail={{ paused: true, limited: [], cant: {} }} />)
  fetched.mockResolvedValue(Response.json({ error: 'No' }, { status: 500 }))
  await userEvent.click(screen.getByRole('switch', { name: 'Messages between agents', checked: false }))
  expect(fetched).toHaveBeenLastCalledWith('/api/mail', expect.objectContaining({ body: '{"paused":false}' }))
  expect(await screen.findByRole('alert')).toBeTruthy()
})
it('says in the menu when messages don’t go through', () => {
  const mail = { paused: false, limited: [], cant: {} }
  expect(mailNote(mail)).toBeNull()
  expect(mailNote({ ...mail, limited: ['Alex and Sam'] })).toMatch(/too much/)
  expect(mailNote({ ...mail, paused: true })).toMatch(/paused/)
  expect(mailNote({ ...mail, paused: true, alarm: 'It was changed.' })).toMatch(/stopped/)
})
it('says in the profile why someone can’t write yet', () => {
  render(<Profile person={testConfig.people[0]!} roles={[]} items={[]} state={{ personId: 'admin-worker', status: 'idle', sessions: ['Admin'] }} cantWrite="Type /reload." onClose={() => {}} onSaved={async () => {}} onChat={async () => {}} onOnlyFrom={() => {}} onSomeoneElse={() => {}} />)
  expect(screen.getByRole('region', { name: 'Messages to other agents' }).textContent).toContain('Type /reload.')
})
it('has one choice for writing to others, whatever each tool calls it', async () => {
  let now: RoleContent = { name: 'x', description: '', instructions: '', tools: ['Read', 'ListAgents'] }
  const Form = () => { const [content, set] = useState(now); now = content; return <RoleFields content={content} onChange={set} /> }
  render(<Form />)
  expect(screen.getByText(/can’t write to other agents/)).toBeTruthy()
  await userEvent.click(screen.getByRole('checkbox', { name: /SendMessage/ }))
  expect(now.tools).toEqual(['Read', 'ListAgents', 'SendMessage', 'send_message', 'mcp__ever-tower__send_message'])
  expect(screen.queryByText(/can’t write to/)).toBeNull()
  expect(screen.queryByRole('checkbox', { name: /mcp__/ })).toBeNull()
  await userEvent.click(screen.getByRole('checkbox', { name: /SendMessage/ }))
  expect(now.tools).toEqual(['Read', 'ListAgents'])
})
