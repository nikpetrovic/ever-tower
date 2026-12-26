import { useEffect, useState } from 'react'
import type { SessionChoices } from '../shared/types.ts'
import { loadChoices } from './api.ts'

const LOOK_EVERY_MS = 3000

/** Who a session could be. Looks again and again, so that the page goes on by itself once the user has followed the steps. */
export function useChoices(sessionId: string): { choices: SessionChoices | null; /** The session is closed; what was known stays. */ isClosed: boolean; error: string | null } {
  const [known, setKnown] = useState<{ choices: SessionChoices | null; isClosed: boolean; error: string | null }>({ choices: null, isClosed: false, error: null })
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let isGone = false
    const look = async () => {
      try {
        const choices = await loadChoices(sessionId)
        if (!isGone) setKnown((k) => ({ choices: choices ?? k.choices, isClosed: choices === null, error: null }))
      } catch (e) {
        if (!isGone) setKnown((k) => ({ ...k, error: e instanceof Error ? e.message : String(e) }))
      }
      if (!isGone) timer = setTimeout(() => void look(), LOOK_EVERY_MS)
    }
    void look()
    return () => { isGone = true; clearTimeout(timer) }
  }, [sessionId])
  return known
}
