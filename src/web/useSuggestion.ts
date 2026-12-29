import { useEffect, useState } from 'react'
import type { Item } from '../shared/types.ts'
import { loadSuggestion } from './api.ts'

/** The reply suggested for a message. Null until it is there, and when there is none. */
export function useSuggestion(item: Item | undefined): string | null {
  const [found, setFound] = useState<{ key: string; text: string | null } | null>(null)
  // A note can change while it is open.
  const key = item ? JSON.stringify([item.id, item.text]) : null
  useEffect(() => {
    if (!item || key === null) return
    let isCurrent = true
    // Only a help: without it, the user writes as always.
    loadSuggestion(item.id).catch(() => null).then((text) => { if (isCurrent) setFound({ key, text }) })
    return () => { isCurrent = false }
  }, [key])
  return found?.key === key ? found?.text ?? null : null
}
