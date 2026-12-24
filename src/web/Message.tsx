import { memo } from 'react'
import type { Item } from '../shared/types.ts'
import { MessageText } from './MessageText.tsx'
import { PartyFace, useParty } from './people.tsx'

const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' })

export function Tag({ item }: { item: Item }) {
  if (item.kind === 'update') return <span className="tag">Update</span>
  if (item.via === 'note') return <span className="tag">{item.edited ? '(edited note)' : '(note)'}</span>
  if (item.delivery === 'unconfirmed') return <span className="tag">Delivery not confirmed</span>
  if (item.delivery === 'failed') return <span className="tag failed">Not delivered</span>
  return null
}

export function Time({ item }: { item: Item }) {
  return item.dateOnly ? null : <time dateTime={item.at}>{clock.format(new Date(item.at))}</time>
}

/** "worker" gets the console font; the repo or "update" gives the colour. */
export function useItemClass(item: Item, repos: string[]): string {
  const { person } = useParty(item.from)
  const colour = person ? `repo-${repos.indexOf(person.repo)}` : 'outside'
  return [person?.role === 'worker' && 'worker', colour, item.kind === 'update' && 'update'].filter(Boolean).join(' ')
}

export function Who({ item }: { item: Item }) {
  const from = useParty(item.from)
  const to = useParty(item.to)
  return (
    <div className="who">
      <b className="from">{from.name}</b>
      {item.to && <span className="to">{` to ${to.name}`}</span>}{' '}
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
      <MessageText text={item.text} />
    </article>
  )
})
