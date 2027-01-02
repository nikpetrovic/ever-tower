import { memo } from 'react'
import { formatTime } from '../shared/profile.ts'
import type { Item } from '../shared/types.ts'
import { Labels } from './Labels.tsx'
import { MessageBody } from './MessageBody.tsx'
import { OutgoingState } from './OutgoingState.tsx'
import { PartyFace, useParty } from './people.tsx'
import { useMessageActions } from './useMessageActions.tsx'

/** As many as styles.css has. */
const REPO_COLOURS = 5

function DeliveryTag({ item }: { item: Item }) {
  if (item.outgoing) return <OutgoingState item={item} outgoing={item.outgoing} />
  if (item.delivery === 'unconfirmed') return <span className="tag">Delivery not confirmed</span>
  if (item.delivery === 'failed') return <span className="tag failed">Not delivered</span>
  return null
}

export function Time({ item }: { item: Item }) {
  return item.dateOnly ? null : <time dateTime={item.at}>{formatTime(item.at)}</time>
}

/** "worker" gets a line at its edge and a slightly stronger background; the repo or "update" gives the colour. */
export function useItemClass(item: Item, repos: string[]): string {
  const { person } = useParty(item.from)
  const colour = item.outgoing ? 'mine' : person ? `repo-${repos.indexOf(person.repo) % REPO_COLOURS}` : 'outside'
  return [person?.role === 'worker' && 'worker', colour, item.kind === 'update' && 'update', item.forYou === 'open' && 'for-you'].filter(Boolean).join(' ')
}

/** Who writes to whom, and what it is. */
export function Who({ item }: { item: Item }) {
  const from = useParty(item.from)
  const to = useParty(item.to)
  return (
    <div className="who">
      <b className="from">{from.name}</b>
      {item.kind === 'update' && <span className="to"> about their work</span>}
      {item.to && <span className="to">{` to ${item.copies ? 'everyone' : item.to.type === 'you' ? 'you' : to.name}`}</span>}{' '}
      <Labels item={item} /> <DeliveryTag item={item} />
    </div>
  )
}

export const Message = memo(function Message({ item, repos }: { item: Item; repos: string[] }) {
  const actions = useMessageActions(item)
  return (
    <article className={`message ${useItemClass(item, repos)}`}>
      <PartyFace party={item.from} size={36} />
      <Time item={item} />
      <Who item={item} />
      <MessageBody item={item} actions={actions} />
    </article>
  )
})
