import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { Item } from '../shared/types.ts'

const NEAR_BOTTOM_PX = 40
const day = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const NOTHING: ReadonlySet<string> = new Set()

interface Props {
  items: Item[]
  render: (item: Item) => ReactNode
  header?: ReactNode
  label?: string
  /** Shown when there are no messages. */
  empty?: string
  /** Jumps to this message and marks it. */
  target?: string | null
  onTargetShown?: () => void
}

const NO_MATCH = 'No messages match. Choose another conversation or turn on more message types.'

/** Scrolling list with day headings. Follows new messages until the reader scrolls up. */
export function MessageList({ items, render, header, label = 'Messages', empty = NO_MATCH, target, onTargetShown }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const known = useRef<ReadonlySet<string> | null>(null)
  const lastTop = useRef(0)
  const [following, setFollowing] = useState(true)
  const [arriving, setArriving] = useState(NOTHING)
  const [highlighted, setHighlighted] = useState<string | null>(null)
  const [unseen, setUnseen] = useState(0)
  /** Off for the first jump to the end, so that opening a conversation doesn't scroll through all of it. */
  const [smooth, setSmooth] = useState(false)

  const toBottom = () => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight
  }
  const follow = () => {
    setFollowing(true)
    setUnseen(0)
    toBottom()
  }

  useLayoutEffect(() => {
    const before = known.current
    known.current = new Set(items.map((i) => i.id))
    const added = before ? items.filter((i) => !before.has(i.id)).map((i) => i.id) : []
    if (added.length > 0) setArriving(new Set(added))
    if (following) toBottom()
    else setUnseen((n) => n + added.length)
    setSmooth(true)
    // Only a change of the messages counts here; "follow" scrolls by itself.
  }, [items])

  useLayoutEffect(() => {
    const element = target ? box.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(target)}"]`) : null
    if (!target || !element || !box.current) return
    box.current.scrollTop = element.offsetTop - box.current.clientHeight / 3
    setFollowing(false)
    setHighlighted(target)
    onTargetShown?.()
  }, [target, onTargetShown])

  // The list gets smaller when the text box below it grows.
  useEffect(() => {
    if (!following || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(toBottom)
    observer.observe(box.current!)
    return () => observer.disconnect()
  }, [following])

  const onScroll = () => {
    const { scrollTop, clientHeight, scrollHeight } = box.current!
    const movedUp = scrollTop < lastTop.current
    lastTop.current = scrollTop
    if (scrollTop + clientHeight >= scrollHeight - NEAR_BOTTOM_PX) {
      setFollowing(true)
      setUnseen(0)
    } else if (movedUp) {
      // The scroll animation only moves down, so moving up is always the reader.
      setFollowing(false)
    }
  }
  const days = items.map((i) => day.format(new Date(i.at)))
  return (
    <div className="list">
      <div className={smooth ? 'scroll smooth' : 'scroll'} ref={box} onScroll={onScroll} tabIndex={0} role="log" aria-label={label}>
        {header}
        {items.length === 0 && <p className="empty">{empty}</p>}
        {items.map((item, i) => (
          <Fragment key={item.id}>
            {days[i] !== days[i - 1] && <h2 className="day">{days[i]}</h2>}
            <div data-id={item.id} className={item.id === highlighted ? 'target' : arriving.has(item.id) ? 'arriving' : undefined}>{render(item)}</div>
          </Fragment>
        ))}
      </div>
      {!following && <button type="button" className="follow" onClick={follow}>Follow ↓{unseen > 0 && ` ${unseen} new`}</button>}
    </div>
  )
}
