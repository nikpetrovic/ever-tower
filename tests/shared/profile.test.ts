import { describe, expect, it } from 'vitest'
import { profileOf } from '../../src/shared/profile.ts'
import type { PersonState } from '../../src/shared/types.ts'
import { item, noteToYou, update } from '../items.ts'

const at = (h: number, m: number) => new Date(2026, 0, 2, h, m).toISOString()
const idle = (personId: string): PersonState => ({ personId, status: 'idle', sessions: [] })

describe('profileOf', () => {
  it('gives the status with the latest update and its time', () => {
    const items = [update('news-worker', 'Removed old settings.', at(18, 26)), update('news-worker', 'Started.', at(9, 0)), item({ from: 'news-worker', at: at(19, 0) })]
    const p = profileOf('news-worker', items, idle('news-worker'), new Date(2026, 0, 2, 20))
    expect(p.now).toBe('Idle. Last: Removed old settings. at 18:26')
    expect(p.earlier).toEqual([{ at: at(9, 0), text: 'Started.' }])
  })
  it('uses message summaries and own notes for a liaison, newest first', () => {
    const items = [
      item({ from: 'news-liaison', summary: 'Rain rule', at: at(8, 0) }), item({ from: 'news-liaison', text: 'x'.repeat(100), at: at(9, 0) }),
      { ...noteToYou('news-liaison', 'Decide wording'), at: at(10, 0) }, item({ from: 'admin-liaison', to: 'news-liaison', at: at(11, 0) }),
    ]
    const p = profileOf('news-liaison', items, idle('news-liaison'), new Date(2026, 0, 2, 20))
    expect(p.now).toBe('Idle. Last: Decide wording at 10:00')
    expect(p.earlier.map((e) => e.text)).toEqual(['x'.repeat(80) + '…', 'Rain rule'])
  })
  it('is only the status when nothing happened yet', () => {
    expect(profileOf('news-worker', [], idle('news-worker'))).toEqual({ now: 'Idle.', earlier: [] })
  })
  it('adds the date when the last activity was on another day', () => {
    expect(profileOf('news-worker', [update('news-worker', 'Built.', at(18, 26))], idle('news-worker'), new Date(2026, 0, 3, 9)).now).toBe('Idle. Last: Built. on 2 January at 18:26')
  })
  it('gives no time for a date-only note', () => {
    expect(profileOf('news-liaison', [{ ...noteToYou('news-liaison', 'Decide'), dateOnly: true }], idle('news-liaison')).now).toBe('Idle. Last: Decide')
  })
})
