// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import type { PersonState } from '../../src/shared/types.ts'
import { Tower } from '../../src/web/App.tsx'
import { towerState } from '../items.ts'

afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals() })
const profile = async (o: Partial<PersonState>) => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({})))
  render(<Tower state={towerState({ states: [{ personId: 'admin-worker', status: 'idle', sessions: ['a'], ...o }] })} connected reload={async () => {}} />)
  await userEvent.click(screen.getAllByRole('button', { name: /Alex W Admin/ })[0]!)
  return (await screen.findByRole('complementary', { name: 'Profile of Alex W Admin' })).textContent
}
it('says in the profile that the safety check is passed', async () => {
  const text = await profile({ guarded: { safeGuard: true } })
  expect(text).toContain('Checked: pi asks you before Alex W Admin changes other projects, pushes or merges.')
  expect(text).not.toContain('safe-guard')
})
it('warns when the user’s own add-on is missing', async () => {
  expect(await profile({ guarded: { safeGuard: false } })).toContain('safe-guard wasn’t found')
})
it('says nothing where there is no check', async () => {
  expect(await profile({})).not.toContain('Checked:')
})
