import type { Item } from './types.ts'

/** How many of the newest messages a list always shows, and how many more each time. */
export const LIST_LENGTH = 100

/**
 * The place of the first message to show; everything after it is shown too.
 * `before` is the first one shown until now: a list that is open never gets shorter at its start.
 */
export function firstShown(items: Item[], before: Pick<Item, 'id' | 'at'> | null, mustShow: (item: Item) => boolean): number {
  const newest = Math.max(0, items.length - LIST_LENGTH)
  const same = before ? items.findIndex((i) => i.id === before.id) : -1
  // When it is gone, the list goes on with the one after it.
  const known = before && same < 0 ? items.findIndex((i) => i.at >= before.at) : same
  const needed = items.findIndex(mustShow)
  return Math.min(newest, ...[known, needed].filter((place) => place >= 0))
}
