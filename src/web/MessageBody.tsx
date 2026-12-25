import { useState } from 'react'
import { asksAreVisible } from '../shared/answers.ts'
import { noteText, shortText } from '../shared/short.ts'
import type { ReactNode } from 'react'
import type { Item } from '../shared/types.ts'
import { MessageText } from './MessageText.tsx'
import { Reactions } from './Reactions.tsx'

interface Props {
  item: Item
  actions?: ReactNode
  /** Ready-made answers. They get to know whether the user can see all that is asked. */
  answers?: (asksAreVisible: boolean) => ReactNode
}

/** The short form of a long message, with the exact text one click away. */
export function MessageBody({ item, actions, answers }: Props) {
  const [open, setOpen] = useState(false)
  const short = shortText(item)
  if (short === null && !actions) return <><MessageText text={noteText(item)} /><Reactions item={item} /></>
  return (
    <div className="body">
      <MessageText text={open || short === null ? noteText(item) : short} />
      <Reactions item={item} />
      <div className="body-actions">
        {short !== null && <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Show less' : 'Show all'}</button>}
        {actions}
      </div>
      {answers?.(open || asksAreVisible(item))}
    </div>
  )
}
