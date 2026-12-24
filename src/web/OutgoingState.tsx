import { useEffect, useState } from 'react'
import type { Item, Outgoing } from '../shared/types.ts'
import { LabelTag } from './Labels.tsx'

const LATE_MS = 60_000
const WORDS: Record<Outgoing['state'], string> = { sending: 'Sending…', sent: 'Sent, not read yet', read: 'Read', failed: 'Not sent.', unknown: 'Maybe not sent.' }
const LATE = 'Not read yet. The agent may be busy, or waiting for your OK in its terminal.'

/** Turns true once the time has passed. */
function useIsLate(at: string): boolean {
  const left = new Date(at).getTime() + LATE_MS - Date.now()
  const [isLate, setIsLate] = useState(left <= 0)
  useEffect(() => {
    if (left <= 0) return
    const timer = setTimeout(() => setIsLate(true), left)
    return () => clearTimeout(timer)
    // The time of a message never changes.
  }, [at])
  return isLate
}

/** How a message from the user is doing. */
export function OutgoingState({ item, outgoing: { state, reason, urgent } }: { item: Item; outgoing: Outgoing }) {
  const isLate = useIsLate(item.at)
  const words = state === 'sent' && isLate ? LATE : WORDS[state]
  const isWrong = state === 'failed' || state === 'unknown'
  return (
    <span>
      {urgent && <><LabelTag label="urgent" />{' '}</>}
      <span className={isWrong ? 'tag failed' : 'tag'}>{words}{reason && `${/[.…]$/.test(words) ? '' : '.'} ${reason}`}</span>
    </span>
  )
}
