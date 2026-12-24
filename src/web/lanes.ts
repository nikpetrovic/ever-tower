import type { Item, Party } from '../shared/types.ts'

export interface LaneSpan { from: number; to: number; arrow: 'left' | 'right' | null }

/** The lanes an item covers. Without a second person it stays in the lane of the only one. */
export function laneSpan(item: Item, order: string[]): LaneSpan {
  const lane = (p: Party | null) => (p?.type === 'person' ? order.indexOf(p.personId) : -1)
  const sender = lane(item.from)
  const recipient = lane(item.to)
  if (sender < 0 || recipient < 0 || sender === recipient) {
    const only = Math.max(sender, recipient, 0)
    return { from: only, to: only, arrow: null }
  }
  return { from: Math.min(sender, recipient), to: Math.max(sender, recipient), arrow: sender < recipient ? 'right' : 'left' }
}
