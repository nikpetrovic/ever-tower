import { useState } from 'react'
import { noteText, shortText } from '../shared/short.ts'
import type { ReactNode } from 'react'
import type { Item } from '../shared/types.ts'
import { MessageText } from './MessageText.tsx'

/** The short form of a long message, with the exact text one click away. */
export function MessageBody({ item, actions }: { item: Item; actions?: ReactNode }) {
  const [open, setOpen] = useState(false)
  const short = shortText(item)
  if (short === null && !actions) return <MessageText text={noteText(item)} />
  return (
    <div className="body">
      <MessageText text={open || short === null ? noteText(item) : short} />
      <div className="body-actions">
        {short !== null && <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Show less' : 'Show all'}</button>}
        {actions}
      </div>
    </div>
  )
}
