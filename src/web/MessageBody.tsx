import { useState } from 'react'
import { noteText, partsOf, shortText } from '../shared/short.ts'
import type { ReactNode } from 'react'
import type { Item } from '../shared/types.ts'
import { MessageText } from './MessageText.tsx'
import { Reactions } from './Reactions.tsx'
import { useReading } from './reading.ts'

export interface Shown { isWhole: boolean; isRead: boolean }

interface Props {
  item: Item
  actions?: ReactNode
  /** Ready-made answers. Nobody should say yes to something they haven't seen, so they get to know whether the message is whole, and was read. */
  answers?: (shown: Shown) => ReactNode
}

/** The short form of a long message, with the exact text one click away. */
export function MessageBody({ item, actions, answers }: Props) {
  const [open, setOpen] = useState(false)
  const short = shortText(item)
  const parts = partsOf(item)
  const isWhole = open || short === null || parts?.hasMore === false
  const reading = useReading(item, answers && isWhole && item.forYou === 'open' ? item.text : null)
  if (short === null && !actions) return <><MessageText text={noteText(item)} /><Reactions item={item} /></>
  const more = <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Show less' : 'Show more'}</button>
  return (
    <div className="body" ref={reading.all} data-part="all">
      <span ref={reading.start} data-part="start" />
      <MessageText text={open || short === null ? noteText(item) : parts?.start ?? short} />
      {parts && !open && <>{parts.hasMore && <div className="body-actions">{more}</div>}<div className="last-words"><MessageText text={parts.end} /></div></>}
      <span ref={reading.end} data-part="end" />
      <Reactions item={item} />
      <div className="body-actions">
        {short !== null && (open || !parts) && more}
        {actions}
      </div>
      {answers?.({ isWhole, isRead: reading.isRead })}
    </div>
  )
}
