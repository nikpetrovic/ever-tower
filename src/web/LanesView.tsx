import { useCallback, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { formatTime } from '../shared/profile.ts'
import type { Item, Person } from '../shared/types.ts'
import { LaneDialog } from './LaneDialog.tsx'
import { LaneHead, OthersHead } from './LaneHeads.tsx'
import { hasLane, heirsOf, laneSpan, parseChoice, moveLane, planLanes, quietOnes, toggleLane, toggleOthers, toOthers, withNewcomers } from './lanes.ts'
import type { LaneChoice, LaneOrder } from './lanes.ts'
import { LatestInLane } from './LatestInLane.tsx'
import { Time, useItemClass, Who } from './Message.tsx'
import { MessageBody } from './MessageBody.tsx'
import { MessageList } from './MessageList.tsx'
import { activityOf, DirectoryContext } from './people.tsx'
import { useLaneDrag } from './useLaneDrag.ts'
import { useMessageActions } from './useMessageActions.tsx'
import { useStored } from './useStored.ts'

const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' })
/** The time, and the day when it isn't today. */
const when = ({ at, dateOnly }: Item) => [day.format(new Date(at)) !== day.format(new Date()) || dateOnly ? day.format(new Date(at)) : '', dateOnly ? '' : formatTime(at)].filter(Boolean).join(', ')

/** The latest message to, from or among those without a lane. */
const latestInOthers = (items: Item[], order: LaneOrder) => items.findLast((i) => hasLane(i, order) && laneSpan(i, order).to === order.ids.length)

function Hop({ item, order, repos }: { item: Item; order: LaneOrder; repos: string[] }) {
  const { from, to, arrow } = laneSpan(item, order)
  const actions = useMessageActions(item)
  const rails = order.others ? [...order.ids, 'others'] : order.ids
  return (
    <div className="lane-row">
      {rails.map((id, i) => <i key={id} className="rail" style={{ gridColumn: i + 1 }} />)}
      <article data-others={(order.others && to === order.ids.length) || undefined} className={`hop ${useItemClass(item, repos)}`} style={{ gridColumn: `${from + 1} / ${to + 2}` }}>
        <div className="hop-head"><Who item={item} /><Time item={item} /></div>
        {arrow && <div className={`arrow ${arrow}`} />}
        <MessageBody item={item} actions={actions} />
      </article>
    </div>
  )
}

interface Props {
  conversationId: string
  conversationName: string
  items: Item[]
  people: Person[]
  /** Agents who aren't in this conversation, so they can't have a lane here. */
  missing: Person[]
  onShowEveryone: () => void
  repos: string[]
}

/** One lane per chosen person, and "Others" for the rest; a message stretches from its sender to its recipient. */
export function LanesView({ conversationId, conversationName, items, people, missing, onShowEveryone, repos }: Props) {
  const { states, everyone } = useContext(DirectoryContext)
  const heirs = useMemo(() => heirsOf(everyone), [everyone])
  const [stored, setStored] = useStored(`lanes:${conversationId}`, '')
  const [choosing, setChoosing] = useState(false)
  const [moved, setMoved] = useState('')
  const chooseButton = useRef<HTMLButtonElement>(null)
  const openDialog = () => {
    // Gets the focus back afterwards. "Others" may be gone by then.
    chooseButton.current?.focus()
    setChoosing(true)
  }
  const closeDialog = useCallback(() => setChoosing(false), [])

  const choice = useMemo(() => withNewcomers(people, parseChoice(stored)), [people, stored])
  const plan = useMemo(() => planLanes(people, choice), [people, choice])
  const { shown, rest, others } = plan
  const order = useMemo(() => ({ ids: shown.map((p) => p.id), others, heirs }), [shown, others, heirs])
  const visible = useMemo(() => items.filter((i) => hasLane(i, order)), [items, order])
  const hidden = items.length - visible.length
  const latest = useMemo(() => (others ? latestInOthers(items, order) : undefined), [items, order, others])

  /** Its messages may be far above the end, and the lane would look empty. */
  const [target, setTarget] = useState<string | null>(null)
  const clearTarget = useCallback(() => setTarget(null), [])
  const quiet = () => quietOnes(people, people.map((p) => p.id).filter((id) => activityOf(id, states).status === 'offline'), items)
  const switchOthers = () => {
    const next = toggleOthers(people, choice, quiet())
    const wanted = planLanes(people, next)
    const latest = wanted.others ? latestInOthers(items, { ids: wanted.shown.map((p) => p.id), others: true, heirs }) : undefined
    // The last message of all is in sight anyway.
    if (latest && latest !== items.at(-1)) setTarget(latest.id)
    return next
  }

  const save = (next: LaneChoice | null) => setStored(next ? JSON.stringify({ ...next, known: people.map((p) => p.id) }) : '')
  // An older choice, or someone who has left EverTower, can leave it without anyone.
  const isDeserted = others && rest.length === 0 && people.length > 1
  useLayoutEffect(() => {
    if (isDeserted) save(toggleOthers(people, choice && { ...choice, others: false }, quiet()))
  }, [isDeserted])
  const remove = (next: LaneChoice | null) => {
    save(next)
    // The pressed button is gone afterwards.
    chooseButton.current?.focus()
  }
  const move = (id: string, to: number) => {
    const place = Math.min(Math.max(to, 0), shown.length - 1)
    save(moveLane(people, choice, id, place))
    setMoved(`${shown.find((p) => p.id === id)?.name} is now lane ${place + 1} of ${shown.length}`)
  }
  const { drag, handlers } = useLaneDrag(order.ids, move)
  const boxFor = (id: string, i: number) => {
    if (shown.length < 2) return undefined
    if (drag?.id === id) return { ...handlers(id), className: 'movable moving', style: { transform: `translateX(${drag.shift}px)` } }
    // Where the lane will land.
    const isTarget = drag && drag.to !== drag.from && drag.to === i
    return { ...handlers(id), className: isTarget ? `movable ${drag.to < drag.from ? 'drop-before' : 'drop-after'}` : 'movable' }
  }
  const heads = (
    <div className="lane-heads">
      {shown.map((p, i) => <LaneHead key={p.id} person={p} box={boxFor(p.id, i)} onStep={shown.length > 1 ? (by) => move(p.id, i + by) : undefined}
        onRemove={shown.length > 1 ? () => remove(toggleLane(people, choice, p.id)) : undefined} />)}
      {others && <OthersHead people={rest} onChoose={openDialog} onRemove={() => remove(switchOthers())}><LatestInLane item={latest ?? null} time={latest ? when(latest) : ''} items={visible} onShow={setTarget} /></OthersHead>}
    </div>
  )
  const notHere = missing.length > 0 && <p className="not-here">Not in “{conversationName}”: {missing.map((p) => p.name).join(', ')}. <button type="button" className="quiet" onClick={onShowEveryone}>Show everyone</button></p>
  return (
    <div className="lanes" style={{ '--lanes': shown.length + Number(others) } as React.CSSProperties}>
      <div className="lane-bar">
        <button ref={chooseButton} type="button" className="quiet" onClick={openDialog}>Choose lanes ({shown.length} of {people.length}{others && ' + Others'})</button>
        {latest && <button type="button" className="quiet" title="Go to this message" onClick={() => setTarget(latest.id)}>Latest in Others: {when(latest)}</button>}
        {!others && rest.length > 0 && <p role="status">Not shown: {rest.map((p) => p.name).join(', ')}. {hidden > 0 && `${hidden} ${hidden === 1 ? 'message is' : 'messages are'} hidden. `}<button type="button" className="quiet" onClick={() => remove(switchOthers())}>Show Others</button></p>}
        {rest.length > 0 && <button type="button" className="quiet" onClick={() => remove(rest.reduce((c, p) => toggleLane(people, c, p.id), choice))}>Give everyone a lane</button>}
        {notHere}
        <p role="status" className="only-heard">{moved}</p>
      </div>
      {/* Hiding messages starts the list again, so that old ones don't count as new when they come back. */}
      <MessageList key={others || rest.length === 0 ? 'all' : order.ids.toSorted().join()} items={visible} header={heads} target={target} onTargetShown={clearTarget} render={(item) => <Hop item={item} order={order} repos={repos} />} />
      {choosing && <LaneDialog people={people} plan={plan} onOwnLane={(id) => save(toggleLane(people, choice, id))} onOthers={(id) => save(toOthers(people, choice, id))} onToggleOthers={() => save(switchOthers())} onClose={closeDialog} missing={notHere} />}
    </div>
  )
}
