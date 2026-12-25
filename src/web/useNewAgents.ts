import type { RunningAgent } from '../shared/types.ts'
import { useStored } from './useStored.ts'

/** Running agents the user hasn't looked at yet. */
export function useNewAgents(running: RunningAgent[]): { unseen: RunningAgent[]; markSeen: (sessionId: string) => void } {
  const [stored, setStored] = useStored('seenAgents', '')
  const seen = stored.split(' ')
  return {
    unseen: running.filter((r) => !seen.includes(r.sessionId)),
    // Closed sessions are forgotten.
    markSeen: (sessionId) => setStored([...seen.filter((id) => id !== sessionId && running.some((r) => r.sessionId === id)), sessionId].join(' ')),
  }
}
