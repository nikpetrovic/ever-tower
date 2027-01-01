import { useEffect, useRef } from 'react'
import type { SignalState } from '../shared/types.ts'
import { send } from './api.ts'
import { hasPhone } from './PhoneTiming.tsx'

const USES = ['pointerdown', 'keydown', 'wheel', 'touchmove'] as const
const PAUSE_MS = 20_000
/** While messages go to the phone, the next use has to stop them quickly. */
const SHORT_PAUSE_MS = 1000

/** Tells EverTower that the user is at the page, so that their phone can stay quiet. An open page alone doesn't count. */
export function useUsing(signal: SignalState | undefined): void {
  const isConnected = hasPhone(signal)
  const pause = signal?.timing?.isOpen && signal.timing.when !== 'always' ? SHORT_PAUSE_MS : PAUSE_MS
  const last = useRef(-Infinity)
  useEffect(() => {
    if (!isConnected) return
    const report = () => {
      if (Date.now() - last.current < pause) return
      last.current = Date.now()
      // The page already says when EverTower can't be reached. The next use tries again.
      send('POST', '/api/signal/used').catch(() => { last.current = -Infinity })
    }
    for (const use of USES) window.addEventListener(use, report, { capture: true, passive: true })
    return () => { for (const use of USES) window.removeEventListener(use, report, { capture: true }) }
  }, [isConnected, pause])
}
