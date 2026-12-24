import { memo } from 'react'
import { formatTime } from '../shared/profile.ts'
import type { Item } from '../shared/types.ts'
import { MessageBody } from './MessageBody.tsx'
import { OutgoingState } from './OutgoingState.tsx'
import { PartyFace, useParty } from './people.tsx'

export function DeliveryTag({ item }: { item: Item }) {
  if (item.outgoing) return <> <OutgoingState item={item} outgoing={item.outgoing} /></>
  if (item.delivery === 'unconfirmed') return <span className="tag"> Delivery not confirmed</span>
  if (item.delivery === 'failed') return <span className="tag failed"> Not delivered</span>
  return null
}

export const ForYouTag = () => <span className="for-you-tag">★ For you</span>

function Tag({ item }: { item: Item }) {
  if (item.kind === 'update') return <span className="tag">Update</span>
  if (item.forYou === 'open') return <ForYouTag />
  if (item.via === 'note') return <span className="tag">{item.edited ? '(edited note)' : '(note)'}</span>
  return <DeliveryTag item={item} />
}

export function Time({ item }: { item: Item }) {
  return item.dateOnly ? null : <time dateTime={item.at}>{formatTime(item.at)}</time>
}

/** "worker" gets a line at its edge and a slightly stronger background; the repo or "update" gives the colour. */
export function useItemClass(item: Item, repos: string[]): string {
  const { person } = useParty(item.from)
  const colour = item.outgoing ? 'mine' : person ? `repo-${repos.indexOf(person.repo)}` : 'outside'
  return [person?.role === 'worker' && 'worker', colour, item.kind === 'update' && 'update', item.forYou === 'open' && 'for-you'].filter(Boolean).join(' ')
}

function Who({ item }: { item: Item }) {
  const from = useParty(item.from)
  const to = useParty(item.to)
  return (
    <div className="who">
      <b className="from">{from.name}</b>
      {item.to && <span className="to">{` to ${item.to.type === 'you' ? 'you' : to.name}`}</span>}{' '}
      <Tag item={item} />
    </div>
  )
}

export const Message = memo(function Message({ item, repos }: { item: Item; repos: string[] }) {
  return (
    <article className={`message ${useItemClass(item, repos)}`}>
      <PartyFace party={item.from} size={36} />
      <Time item={item} />
      <Who item={item} />
      <MessageBody item={item} />
    </article>
  )
})
