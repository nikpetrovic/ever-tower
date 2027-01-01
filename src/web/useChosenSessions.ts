import { useMemo } from 'react'
import type { PersonState } from '../shared/types.ts'
import { useStored } from './useStored.ts'

/** Which session of someone gets the messages. The name is only for when it is closed: an open session can get another one. */
type Chosen = Readonly<Record<string, { id: string; name: string }>>

/** An ID for each open session, or its name when it has none. */
const openOnes = ({ sessions, consoles }: PersonState) =>
  consoles?.map((c) => ({ id: c.sessionId ?? c.name, name: c.name })) ?? sessions.map((name) => ({ id: name, name }))

/** Adds to everyone with an open session which one the user has chosen. */
export const withChosen = (states: PersonState[], chosen: Chosen): PersonState[] => states.map((state) => {
  const choice = chosen[state.personId]
  if (!choice || state.sessions.length === 0) return state
  const open = openOnes(state).find((s) => s.id === choice.id)
  return { ...state, chosen: { name: open?.name ?? choice.name, isOpen: open !== undefined } }
})

function read(stored: string): Chosen {
  try {
    const value: unknown = JSON.parse(stored)
    if (typeof value !== 'object' || value === null) return {}
    return Object.fromEntries(Object.entries(value).filter(([, c]) => typeof c?.id === 'string' && typeof c?.name === 'string'))
  } catch {
    // Someone else has written there. Then nothing is chosen.
    return {}
  }
}

/** Remembers the chosen sessions in the browser. */
export function useChosenSessions(states: PersonState[]): { states: PersonState[]; chooseSession: (personId: string, name: string) => void } {
  const [stored, store] = useStored('sessions', '{}')
  const chosen = useMemo(() => read(stored), [stored])
  const all = useMemo(() => withChosen(states, chosen), [states, chosen])
  const chooseSession = (personId: string, name: string) => {
    const session = states.filter((s) => s.personId === personId).flatMap(openOnes).find((s) => s.name === name)
    if (session) store(JSON.stringify({ ...chosen, [personId]: session }))
  }
  return { states: all, chooseSession }
}
