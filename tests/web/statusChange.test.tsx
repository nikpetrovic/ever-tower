// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { PersonState, Status } from '../../src/shared/types.ts'
import { Tower } from '../../src/web/App.tsx'
import { towerState } from '../items.ts'

const at = (personId: string, status: Status): PersonState => ({ personId, status, sessions: ['S'], consoles: [{ name: 'S', status, attachId: null }] })
const page = (...states: PersonState[]) => <Tower state={towerState({ states })} connected reload={async () => {}} />
const lane = (name: string) => [...document.querySelectorAll('.lane')].find((l) => l.querySelector('b')!.textContent!.startsWith(name))!
const changedIn = (name: string) => [...lane(name).querySelectorAll('.status.changed, .lane-flash')].length

describe('a status that changes', () => {
  beforeEach(() => { localStorage.clear(); localStorage.setItem('view', 'Lanes') })
  afterEach(cleanup)

  it('stands out in the lane of that agent only, and not when the page opens', () => {
    const { rerender } = render(page(at('admin-worker', 'idle'), at('news-worker', 'working')))
    expect(document.querySelectorAll('.changed, .lane-flash')).toHaveLength(0)
    rerender(page(at('admin-worker', 'waiting'), at('news-worker', 'working')))
    expect(changedIn('Alex')).toBe(2)
    expect(lane('Alex').querySelector('.lane-flash')!.className).toContain('waiting')
    expect(changedIn('Sam')).toBe(0)
  })
  it('plays again with every change, but not when the same status is reported again', () => {
    const { rerender } = render(page(at('admin-worker', 'idle')))
    rerender(page(at('admin-worker', 'working')))
    const first = lane('Alex').querySelector('.status')
    rerender(page(at('admin-worker', 'working')))
    expect(lane('Alex').querySelector('.status')).toBe(first)
    rerender(page(at('admin-worker', 'idle')))
    expect(lane('Alex').querySelector('.status')).not.toBe(first)
  })
  it('stands out in the people list and on the photo', () => {
    const { rerender } = render(page(at('admin-worker', 'idle')))
    rerender(page(at('admin-worker', 'working')))
    expect(document.querySelectorAll('.sidebar .status.changed')).toHaveLength(1)
    expect(document.querySelectorAll('.sidebar .dot.changed')).toHaveLength(1)
  })
  it('stands out in "Others" when an agent there changes, not when the user moves one there', async () => {
    const { rerender } = render(page(at('admin-worker', 'idle'), at('news-worker', 'working')))
    for (const name of ['Alex W Admin', 'Sam W News']) await userEvent.click(screen.getByRole('button', { name: `Remove ${name} from the lanes` }))
    expect(changedIn('Others')).toBe(0)
    rerender(page(at('admin-worker', 'idle'), at('news-worker', 'idle')))
    expect(changedIn('Others')).toBe(2)
  })
})
