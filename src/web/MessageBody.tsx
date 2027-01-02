import { useState } from 'react'
import { noteText, partsOf, shortText } from '../shared/short.ts'
import type { ReactNode } from 'react'
import type { Item } from '../shared/types.ts'
import { neededBlocks, withoutNeeded } from '../shared/needed.ts'
import { NeededDone } from './NeededDone.tsx'
import { MessageText } from './MessageText.tsx'
import { Missed } from './Missed.tsx'
import { Reactions } from './Reactions.tsx'
import { useReading } from './reading.ts'

export interface Shown { isWhole: boolean; isRead: boolean }

interface Props {
  item: Item
  actions?: ReactNode
  /** The whole text at once. */
  startsOpen?: boolean
  /** Ready-made answers. Nobody should say yes to something they haven't seen, so they get to know whether the message is whole, and was read. */
  answers?: (shown: Shown) => ReactNode
}

/** The short form of a long message, with the exact text one click away. */
export function MessageBody(props: Props) {
  const blocks = props.item.forYou === 'open' ? neededBlocks(props.item.text) : ''
  if (blocks === '') return <Body {...props} />
  // What is missing stands apart, so that it is never hidden behind "Show more".
  return <Body {...props} item={{ ...props.item, text: withoutNeeded(props.item.text) }} card={<><MessageText text={blocks} /><NeededDone item={props.item} /></>} />
}

const Saved = ({ item: { saved } }: { item: Item }) => saved ? <p className="passed">Saved for the team in <code>{saved}</code></p> : null

function Body({ item, actions, startsOpen = false, answers, card }: Props & { card?: ReactNode }) {
  const [open, setOpen] = useState(startsOpen)
  const short = shortText(item)
  const parts = partsOf(item)
  const isWhole = open || short === null || parts?.hasMore === false
  const reading = useReading(item, answers && isWhole && item.forYou === 'open' ? item.text : null)
  if (short === null && !actions && !card) return <><MessageText text={noteText(item)} /><Reactions item={item} /><Saved item={item} /><Missed item={item} /></>
  const more = <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Show less' : 'Show more'}</button>
  return (
    <div className="body" ref={reading.all} data-part="all">
      <span ref={reading.start} data-part="start" />
      <MessageText text={open || short === null ? noteText(item) : parts?.start ?? short} />
      {parts && !open && <>{parts.hasMore && <div className="body-actions">{more}</div>}<div className="last-words"><MessageText text={parts.end} /></div></>}
      <span ref={reading.end} data-part="end" />
      {card}
      <Reactions item={item} />
      <Saved item={item} />
      <Missed item={item} />
      <div className="body-actions">
        {short !== null && (open || !parts) && more}
        {actions}
      </div>
      {answers?.({ isWhole, isRead: reading.isRead })}
    </div>
  )
}
