import { Fragment, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { Item } from '../shared/types.ts'

const NEAR_BOTTOM_PX = 40
const day = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

/** Scrolling list with day headings. Follows new messages only when the reader is already at the bottom. */
export function MessageList({ items, render, header }: { items: Item[]; render: (item: Item) => ReactNode; header?: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const atBottom = useRef(true)
  const known = useRef<ReadonlySet<string>>(new Set())
  const [hasNew, setHasNew] = useState(false)

  const toBottom = () => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight
    atBottom.current = true
    setHasNew(false)
  }
  useLayoutEffect(() => {
    const added = items.some((i) => !known.current.has(i.id))
    known.current = new Set(items.map((i) => i.id))
    if (!added) return
    if (atBottom.current) toBottom()
    else setHasNew(true)
  }, [items])

  const onScroll = () => {
    const { scrollTop, clientHeight, scrollHeight } = box.current!
    atBottom.current = scrollTop + clientHeight >= scrollHeight - NEAR_BOTTOM_PX
    if (atBottom.current) setHasNew(false)
  }
  const days = items.map((i) => day.format(new Date(i.at)))
  return (
    <div className="list">
      <div className="scroll" ref={box} onScroll={onScroll} tabIndex={0} role="log" aria-label="Messages">
        {header}
        {items.length === 0 && <p className="empty">No messages match. Choose another conversation or turn on more message types.</p>}
        {items.map((item, i) => (
          <Fragment key={item.id}>
            {days[i] !== days[i - 1] && <h2 className="day">{days[i]}</h2>}
            {render(item)}
          </Fragment>
        ))}
      </div>
      {hasNew && <button type="button" className="new-messages" onClick={toBottom}>New messages ↓</button>}
    </div>
  )
}
