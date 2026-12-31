import { useEffect, useSyncExternalStore } from 'react'

type Highlighter = typeof import('./highlighter.ts')

let loaded: Highlighter | null = null
let loading = false
const listeners = new Set<() => void>()
const listen = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

async function load(): Promise<void> {
  if (loaded || loading) return
  loading = true
  try {
    loaded = await import('./highlighter.ts')
    for (const listener of listeners) listener()
  } catch {
    // Without it, code is plain but complete. The next block of code tries again.
  } finally {
    loading = false
  }
}

/** What colours code. It is large, so it's loaded only once a message has code. Null until then. */
export function useHighlighter(isNeeded: boolean): Highlighter | null {
  useEffect(() => { if (isNeeded) void load() }, [isNeeded])
  return useSyncExternalStore(listen, () => loaded)
}
