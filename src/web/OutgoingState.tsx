import { useContext, useEffect, useState } from 'react'
import type { Item, Outgoing } from '../shared/types.ts'
import { LabelTag } from './Labels.tsx'
import { DirectoryContext } from './people.tsx'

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

/** How the copies of a message to everyone are doing. */
function CopiesState({ copies }: { copies: Item[] }) {
  const { everyone } = useContext(DirectoryContext)
  const nameOf = ({ to }: Item) => everyone.find((p) => to?.type === 'person' && p.id === to.personId)?.name ?? 'Unknown'
  const inState = (...states: Outgoing['state'][]) => copies.filter((c) => states.includes(c.outgoing!.state))
  const read = inState('read')
  const missing = read.filter((c) => c.outgoing!.replied === false)
  return (
    <span>
      {copies[0]!.outgoing!.urgent && <><LabelTag label="urgent" />{' '}</>}
      <span className="tag">{inState('sending').length > 0 ? 'Sending…' : `Read by ${read.length} of ${copies.length}${missing.length > 0 ? '.' : ''}`}</span>
      {missing.length > 0 && <>{' '}<span className="tag">No reply yet: {missing.map(nameOf).join(', ')}</span></>}
      {inState('failed', 'unknown').map((c) => <span key={c.id}>{' '}<span className="tag failed">{c.outgoing!.state === 'failed' ? 'Not sent' : 'Maybe not sent'} to {nameOf(c)}. {c.outgoing!.reason}</span></span>)}
    </span>
  )
}

/** How a message from the user is doing. */
export const OutgoingState = ({ item, outgoing }: { item: Item; outgoing: Outgoing }) =>
  (item.copies ? <CopiesState copies={item.copies} /> : <SingleState item={item} outgoing={outgoing} />)

function SingleState({ item, outgoing: { state, reason, urgent } }: { item: Item; outgoing: Outgoing }) {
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
