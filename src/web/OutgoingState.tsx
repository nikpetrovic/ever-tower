import { useContext, useEffect, useState } from 'react'
import type { Item, Outgoing } from '../shared/types.ts'
import { LabelTag } from './Labels.tsx'
import { DirectoryContext, listNames } from './people.tsx'

const LATE_MS = 60_000
const WORDS: Record<Outgoing['state'], string> = { waiting: 'Waiting until the agent can be reached.', sending: 'Sending…', sent: 'Sent, not read yet', read: 'Read', failed: 'Not sent.', unknown: 'Maybe not sent.' }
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
      <span className="tag">{inState('sending').length > 0 ? 'Sending…' : `Read by ${read.length} of ${copies.length}${missing.length + inState('waiting').length > 0 ? '.' : ''}`}</span>
      {missing.length > 0 && <>{' '}<span className="tag">No reply yet: {missing.map(nameOf).join(', ')}</span></>}
      {inState('waiting').length > 0 && <>{' '}<span className="tag">{listNames(everyone.filter((p) => inState('waiting').some((c) => c.to?.type === 'person' && c.to.personId === p.id)))} can’t be reached and {inState('waiting').length > 1 ? 'get' : 'gets'} this later.</span></>}
      {inState('failed', 'unknown').map((c) => <span key={c.id}>{' '}<span className="tag failed">{c.outgoing!.state === 'failed' ? 'Not sent' : 'Maybe not sent'} to {nameOf(c)}. {c.outgoing!.reason}</span></span>)}
    </span>
  )
}

const TOLD: Record<NonNullable<Outgoing['editing']>, ((names: string, many: boolean) => string) | null> = {
  sending: (names, many) => `${names} ${many ? 'are' : 'is'} being asked to wait.`,
  sent: (names, many) => `${names} ${many ? 'were' : 'was'} asked to wait, but when busy may see it only after the current step.`,
  read: (names, many) => `${names} ${many ? 'have' : 'has'} read that a new version is coming.`,
  untold: (names) => `${names} couldn’t be asked to wait, and may act on the old version.`,
  unneeded: null,
}

/** Never claims that an agent waits: EverTower only knows whether they were asked. */
function EditingState({ copies }: { copies: Item[] }) {
  const { everyone } = useContext(DirectoryContext)
  const lines = (Object.keys(TOLD) as NonNullable<Outgoing['editing']>[]).flatMap((state) => {
    const those = everyone.filter((p) => copies.some((c) => c.outgoing!.editing === state && c.to?.type === 'person' && c.to.personId === p.id))
    return those.length > 0 && TOLD[state] ? [TOLD[state](listNames(those), those.length > 1)] : []
  })
  return <span className="tag editing">Being edited. {lines.join(' ')}</span>
}

/** How a message from the user is doing. */
export function OutgoingState({ item, outgoing }: { item: Item; outgoing: Outgoing }) {
  const copies = item.copies ?? [item]
  if (copies.some((c) => c.outgoing!.editing)) return <EditingState copies={copies} />
  return <span>{copies.some((c) => c.outgoing!.viaSignal) && <span className="tag">From Signal. </span>}{copies.some((c) => c.outgoing!.edited) && <span className="tag">Edited. </span>}<SentState item={item} outgoing={outgoing} />{copies.some((c) => c.outgoing!.edited && c.outgoing!.state === 'failed') && <span className="tag failed"> The agent still has the old version and may be waiting for this one. Edit it to send it again, or remove it.</span>}</span>
}

const SentState = ({ item, outgoing }: { item: Item; outgoing: Outgoing }) =>
  (item.copies ? <CopiesState copies={item.copies} /> : <SingleState item={item} outgoing={outgoing} />)

function SingleState({ item, outgoing: { state, reason, urgent } }: { item: Item; outgoing: Outgoing }) {
  const isLate = useIsLate(item.at)
  // Signal says when a message was sent, not when it was read.
  const words = item.to?.type === 'outside' && state === 'sent' ? 'Sent' : state === 'sent' && isLate ? LATE : WORDS[state]
  const isWrong = state === 'failed' || state === 'unknown'
  return (
    <span>
      {urgent && <><LabelTag label="urgent" />{' '}</>}
      <span className={isWrong ? 'tag failed' : 'tag'}>{words}{reason && `${/[.…]$/.test(words) ? '' : '.'} ${reason}`}</span>
    </span>
  )
}
