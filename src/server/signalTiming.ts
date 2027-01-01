import { z } from 'zod'
import type { Item, PhoneTiming } from '../shared/types.ts'

export const timingInput = z.object({ when: z.enum(['auto', 'always', 'never']), minutes: z.number().int().min(1).max(60) })
/** Times in milliseconds. */
export const timingShape = timingInput.extend({
  /** When the user last used the page, and last wrote on the phone. */
  used: z.number(), wrote: z.number(),
  /** Since when messages go to the phone. */
  openedAt: z.number().nullable(),
})
type Stored = z.infer<typeof timingShape>

interface Deps { stored: Stored | undefined; save: (timing: Stored) => void; now: () => number; /** Called after every change that the page shows. */ onChange: (hasOpened: boolean) => void }

/** Decides when messages go to the phone: always, never, or while the user is away from the page. */
export function createTiming({ stored, save, now, onChange }: Deps) {
  let timing: Stored = stored ?? { when: 'auto', minutes: 10, used: now(), wrote: 0, openedAt: null }
  let timer: NodeJS.Timeout | undefined
  const dueAt = () => timing.used + timing.minutes * 60_000
  /** Whoever writes on the phone is there, until they use the page again. */
  const shouldBeOpen = () => timing.when === 'always' || timing.wrote > timing.used || (timing.when === 'auto' && now() >= dueAt())

  const update = (next: Partial<Stored>, isShown = false): void => {
    const wasOpen = timing.openedAt !== null
    timing = { ...timing, ...next }
    const isOpen = shouldBeOpen()
    if (isOpen !== wasOpen) timing = { ...timing, openedAt: isOpen ? now() : null }
    save(timing)
    clearTimeout(timer)
    if (!isOpen && timing.when === 'auto') timer = setTimeout(() => update({}), Math.max(dueAt() - now(), 0))
    if (isShown || isOpen !== wasOpen) onChange(isOpen && !wasOpen)
  }

  return {
    state: (): PhoneTiming => ({ when: timing.when, minutes: timing.minutes, isOpen: timing.openedAt !== null }),
    isOpen: (): boolean => timing.openedAt !== null,
    /** What was said while the user was at the page stays there. Only open questions since the last use are caught up on. */
    lets: ({ at, forYou }: Pick<Item, 'at' | 'forYou'>): boolean => timing.openedAt !== null && Date.parse(at) > (forYou === 'open' ? Math.min(timing.used, timing.openedAt) : timing.openedAt),
    used: () => update({ used: now() }),
    wrote: () => update({ wrote: now() }),
    /** Only the page changes it, so the user is there. */
    set: (next: Pick<Stored, 'when' | 'minutes'>) => update({ ...next, used: now() }, true),
    start: () => update({}),
    stop: () => clearTimeout(timer),
  }
}
