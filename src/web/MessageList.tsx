import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { Item } from '../shared/types.ts'
import { firstShown, LIST_LENGTH } from '../shared/window.ts'
import { loadPlace, savePlace } from './place.ts'
import type { Place } from './place.ts'

const NEAR_BOTTOM_PX = 40
const EDGE_PX = 14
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
  /** Messages the reader has to answer. The list goes to every new message, but stays at one of these until it is answered, and then goes to the next. */
  waitsFor?: (item: Item) => boolean
  /** Goes to the end when the user has sent something, wherever they were reading. */
  endAfterSending?: boolean
  /** Remembers under this name where the reader was, for the next visit. */
  placeKey?: string
  /** The message that is being answered. It stays visible when the list gets smaller. */
  answering?: string | null
}

/** Where the list goes. After an answer, the next question stops right above the text box. */
interface Stop { to: string; edge: 'top' | 'bottom' }
const END: Stop = { to: 'end', edge: 'bottom' }

/** The message where the reader was, or the next one when it is gone. */
const itemAt = (items: Item[], place: Place) => items.find((i) => i.id === place.id) ?? items.find((i) => i.at >= place.at)

const NO_MATCH = 'No messages match. Choose another conversation or turn on more message types.'

/** Scrolling list with day headings. Shows the newest messages, and earlier ones when wanted. Follows new messages until the reader scrolls up, or with `waitsFor`, until one has to be answered. */
export function MessageList({ items, render, header, label = 'Messages', empty = NO_MATCH, target, onTargetShown, waitsFor, endAfterSending, placeKey, answering }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const known = useRef<ReadonlySet<string> | null>(null)
  const lastTop = useRef(0)
  /** The messages as they were before the last change. */
  const order = useRef<string[]>([])
  const [following, setFollowing] = useState(true)
  const [arriving, setArriving] = useState(NOTHING)
  const [highlighted, setHighlighted] = useState<string | null>(null)
  const [unseen, setUnseen] = useState(0)
  /** Open questions the reader can see. */
  const inView = useRef<string[]>([])
  /** The last question answered from here. Its mark changes later, which is no reason to move again. */
  const answeredLast = useRef<string | null>(null)
  /** The same, without those that are mostly out of sight. The list stays at them. */
  const holding = useRef<string[]>([])
  /** Questions that came later and that the reader hasn't seen yet. */
  const unread = useRef<ReadonlySet<string>>(new Set())
  /** On the way to the end, or there. During the animation, questions only pass by. */
  const toEnd = useRef(false)
  /** The question whose lower edge stays at the lower edge of the list, until the reader scrolls or clicks. */
  const [aligned, setAligned] = useState<string | null>(null)
  /** How many messages begin below the visible part. Null at the end. */
  const [below, setBelow] = useState<number | null>(null)
  /** Off for the first jump to the end, so that opening a conversation doesn't scroll through all of it. */
  const [smooth, setSmooth] = useState(false)
  /** The first message that is shown. Earlier ones are left out, because drawing all of them makes the page slow. */
  const [first, setFirst] = useState<Pick<Item, 'id' | 'at'> | null>(null)
  /** The message that stays in its place while earlier ones are added above it. */
  const staying = useRef<{ id: string; top: number } | null>(null)
  /** Where the reader was on the last visit. Only for the first time the list is drawn. */
  const [lastVisit] = useState(() => {
    const place = placeKey === undefined ? null : loadPlace(placeKey)
    return place && !place.end ? itemAt(items, place)?.id : undefined
  })
  const start = firstShown(items, first, (i) => i.forYou === 'open' || i.id === target || i.id === answering || (first === null && i.id === lastVisit) || waitsFor?.(i) === true)
  const shown = items.slice(start)

  const toBottom = () => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight
  }
  const follow = () => {
    toEnd.current = true
    unread.current = new Set()
    setAligned(null)
    setFollowing(true)
    setUnseen(0)
    toBottom()
  }

  const rowOf = (id: string) => box.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)
  /** The empty room below the messages, for the label that says who is working. */
  const roomAtEnd = () => parseFloat(getComputedStyle(box.current!).paddingBottom) || 0
  const alignBottom = (id: string) => {
    const row = rowOf(id)
    if (!row) return
    box.current!.scrollTop = Math.max(0, row.offsetTop + row.offsetHeight + roomAtEnd() - box.current!.clientHeight)
  }
  const countBelow = () => {
    const { clientHeight, scrollHeight } = box.current!
    const scrollTop = toEnd.current ? Math.max(0, scrollHeight - clientHeight) : box.current!.scrollTop
    const edge = scrollTop + clientHeight
    const rows = [...box.current!.querySelectorAll<HTMLElement>('[data-id]')]
    const visible = new Set(rows.filter((r) => r.offsetTop < edge && r.offsetTop + r.offsetHeight > scrollTop).map((r) => r.dataset.id))
    const isMostlyVisible = (r: HTMLElement) =>
      Math.min(edge, r.offsetTop + r.offsetHeight) - Math.max(scrollTop, r.offsetTop) >= Math.min(r.offsetHeight, clientHeight) / 2
    const mostly = new Set(rows.filter(isMostlyVisible).map((r) => r.dataset.id))
    inView.current = waitsFor ? items.filter((i) => visible.has(i.id) && waitsFor(i)).map((i) => i.id) : []
    holding.current = inView.current.filter((id) => mostly.has(id))
    unread.current = new Set([...unread.current].filter((id) => !mostly.has(id)))
    setBelow(edge >= scrollHeight - roomAtEnd() - NEAR_BOTTOM_PX ? null : rows.filter((r) => r.offsetTop >= edge).length)
  }
  /** Where to go when the messages have changed: a message, the end, or nowhere. */
  const nextPlace = (added: string[], isFirst: boolean): Stop | null => {
    const waiting = waitsFor ? items.filter(waitsFor).map((i) => i.id) : []
    const isSettled = (id: string) => {
      const forYou = items.find((i) => i.id === id)?.forYou
      return id !== answeredLast.current && forYou !== 'open' && forYou !== 'replaced'
    }
    // Some answers aren't enough, so the message stays open. The reader is done with it here all the same.
    const direct = items.findLast((i) => added.includes(i.id) && i.outgoing?.answers)?.outgoing?.answers
    const answered = direct ?? inView.current.findLast(isSettled)
    if (endAfterSending && !isFirst && items.some((i) => added.includes(i.id) && i.outgoing)) {
      answeredLast.current = answered ?? answeredLast.current
      return END
    }
    if (answered !== undefined) {
      answeredLast.current = answered
      const place = order.current.indexOf(answered)
      const next = waiting.find((id) => id !== answered && (!order.current.includes(id) || order.current.indexOf(id) > place))
      return next === undefined ? END : { to: next, edge: 'bottom' }
    }
    if (isFirst) return waiting[0] === undefined ? END : { to: waiting[0], edge: 'top' }
    if (!waitsFor) return following ? END : null
    const isHeld = answering || [...holding.current, aligned].some((id) => id !== null && waiting.includes(id))
    if (isHeld) {
      toEnd.current = false
      return null
    }
    const next = waiting.find((id) => unread.current.has(id))
    if (added.length > 0 && next !== undefined) return { to: next, edge: 'bottom' }
    return added.length > 0 || toEnd.current ? END : null
  }

  const isAtEnd = () => {
    const { scrollTop, clientHeight, scrollHeight } = box.current!
    return scrollTop + clientHeight >= scrollHeight - roomAtEnd() - NEAR_BOTTOM_PX
  }
  const remember = (key: string) => {
    const last = items.at(-1)
    if (last && (toEnd.current || isAtEnd())) return savePlace(key, { id: last.id, at: last.at, offset: 0, end: true })
    const { scrollTop } = box.current!
    const row = [...box.current!.querySelectorAll<HTMLElement>('[data-id]')].find((r) => r.offsetTop + r.offsetHeight > scrollTop)
    const item = items.find((i) => i.id === row?.dataset.id)
    if (row && item) savePlace(key, { id: item.id, at: item.at, offset: scrollTop - row.offsetTop })
  }
  /** Goes to where the reader was on the last visit. False when there is no such place. */
  const restore = (key: string): boolean => {
    const place = loadPlace(key)
    if (place?.end) {
      const next = items.find((i) => i.at > place.at && waitsFor?.(i))
      if (next) box.current!.scrollTop = rowOf(next.id)!.offsetTop
      else follow()
      return true
    }
    const item = place && itemAt(items, place)
    const row = item && rowOf(item.id)
    if (!row) return false
    // A message that was opened with "Show more" is short again.
    const offset = item.id === place.id && place.offset < row.offsetHeight ? place.offset : 0
    box.current!.scrollTop = row.offsetTop + offset
    setFollowing(isAtEnd())
    return true
  }

  useLayoutEffect(() => {
    const now = items[start]
    if (now && now.id !== first?.id) setFirst({ id: now.id, at: now.at })
  }, [items, start])

  const showEarlier = () => {
    const [top, next] = [shown[0]!, items[Math.max(0, start - LIST_LENGTH)]!]
    staying.current = { id: top.id, top: rowOf(top.id)!.offsetTop - box.current!.scrollTop }
    setFirst({ id: next.id, at: next.at })
    // The button is gone when there is nothing earlier left.
    if (start <= LIST_LENGTH) box.current!.focus({ preventScroll: true })
  }
  useLayoutEffect(() => {
    if (!staying.current) return
    const { id, top } = staying.current
    staying.current = null
    // At once: the reader shouldn't see the list move.
    box.current!.style.scrollBehavior = 'auto'
    box.current!.scrollTop = rowOf(id)!.offsetTop - top
    box.current!.style.scrollBehavior = ''
  }, [first])

  useLayoutEffect(() => {
    const before = known.current
    known.current = new Set(items.map((i) => i.id))
    const added = before ? items.filter((i) => !before.has(i.id)).map((i) => i.id) : []
    if (added.length > 0) setArriving(new Set(added))
    if (waitsFor && added.length > 0) unread.current = new Set([...unread.current, ...items.filter((i) => added.includes(i.id) && waitsFor(i)).map((i) => i.id)])
    const isRestored = before === null && placeKey !== undefined && restore(placeKey)
    const place = isRestored ? null : nextPlace(added, before === null)
    order.current = items.map((i) => i.id)
    if (place === END) {
      follow()
    } else if (place !== null) {
      toEnd.current = false
      setAligned(place.edge === 'bottom' ? place.to : null)
      if (place.edge === 'bottom') alignBottom(place.to)
      else box.current!.scrollTop = rowOf(place.to)!.offsetTop
    } else if (aligned !== null) {
      alignBottom(aligned)
    } else if (!following) setUnseen((n) => n + added.length)
    countBelow()
    setSmooth(true)
    // Only a change of the messages counts here; "follow" scrolls by itself.
  }, [items])

  useLayoutEffect(() => {
    const element = target ? rowOf(target) : null
    if (!target || !element || !box.current) return
    // In lanes, the message may also be beyond the right edge.
    const beyond = (element.querySelector('article')?.getBoundingClientRect().right ?? 0) - box.current.getBoundingClientRect().right
    // At once: during an animation the list is still near its end, and would follow new messages again.
    box.current.style.scrollBehavior = 'auto'
    if (beyond > 0) box.current.scrollLeft += beyond + EDGE_PX
    box.current.scrollTop = element.offsetTop - box.current.clientHeight / 3
    box.current.style.scrollBehavior = ''
    toEnd.current = false
    setAligned(null)
    setFollowing(false)
    setHighlighted(target)
    onTargetShown?.()
  }, [target, onTargetShown])

  // The list gets smaller when the text box below it grows.
  useEffect(() => {
    if (!following || aligned !== null || answering || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => { if (!waitsFor || toEnd.current) toBottom() })
    observer.observe(box.current!)
    return () => observer.disconnect()
  }, [following, aligned, answering])

  // The text box gets smaller after sending, and hints in the question come and go.
  useEffect(() => {
    if (aligned === null || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => alignBottom(aligned))
    const row = rowOf(aligned)
    for (const element of [box.current, row]) if (element) observer.observe(element)
    return () => observer.disconnect()
  }, [aligned])

  useEffect(() => {
    if (!answering || typeof ResizeObserver === 'undefined') return
    let isFirst = true
    const observer = new ResizeObserver(() => {
      const row = rowOf(answering)
      const { scrollTop, clientHeight } = box.current!
      // Later on only while it is in view: the reader may have scrolled away on purpose.
      const isInView = row && row.offsetTop < scrollTop + clientHeight && row.offsetTop + row.offsetHeight > scrollTop
      if (isFirst || isInView) row?.scrollIntoView({ block: 'nearest' })
      isFirst = false
    })
    observer.observe(box.current!)
    return () => observer.disconnect()
  }, [answering])

  const onScroll = () => {
    const { scrollTop } = box.current!
    const movedUp = scrollTop < lastTop.current
    lastTop.current = scrollTop
    // The list also moves up when it gets more room at its end. Then it is still there.
    if (isAtEnd()) toEnd.current = true
    else if (movedUp) toEnd.current = false
    if (waitsFor) countBelow()
    if (placeKey) remember(placeKey)
    if (isAtEnd()) {
      setFollowing(true)
      setUnseen(0)
    } else if (movedUp) {
      // The scroll animation only moves down, so moving up is always the reader.
      setFollowing(false)
    }
  }
  const release = () => setAligned(null)
  const days = shown.map((i) => day.format(new Date(i.at)))
  return (
    <div className="list">
      <div className={smooth ? 'scroll smooth' : 'scroll'} ref={box} onScroll={onScroll} onWheel={release} onTouchMove={release} onPointerDown={release} onKeyDown={release} tabIndex={0} role="log" aria-label={label}>
        {header}
        {items.length === 0 && <p className="empty">{empty}</p>}
        {start > 0 && <button type="button" className="quiet show-earlier" onClick={showEarlier}>Show earlier messages ({start})</button>}
        {shown.map((item, i) => (
          <Fragment key={item.id}>
            {days[i] !== days[i - 1] && <h2 className="day">{days[i]}</h2>}
            <div data-id={item.id} className={item.id === highlighted ? 'target' : arriving.has(item.id) ? 'arriving' : undefined}>{render(item)}</div>
          </Fragment>
        ))}
      </div>
      {waitsFor
        ? below !== null && <button type="button" className="follow" aria-label={below > 0 ? `↓ ${below} more below` : '↓ More below'} title={below > 0 ? `${below} more below` : 'More below'} onClick={follow}>↓{below > 0 && ` ${below}`}</button>
        : !following && <button type="button" className="follow" onClick={follow}>Follow ↓{unseen > 0 && ` ${unseen} new`}</button>}
    </div>
  )
}
