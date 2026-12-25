import { useCallback, useMemo, useRef, useState } from 'react'
import type { Item, Person } from '../shared/types.ts'
import { LaneDialog } from './LaneDialog.tsx'
import { LaneHead, OthersHead } from './LaneHeads.tsx'
import { hasLane, laneSpan, parseChoice, planLanes, toggleLane, toggleOthers } from './lanes.ts'
import type { LaneChoice, LaneOrder } from './lanes.ts'
import { Time, useItemClass, Who } from './Message.tsx'
import { MessageBody } from './MessageBody.tsx'
import { MessageList } from './MessageList.tsx'
import { useStored } from './useStored.ts'

function Hop({ item, order, repos }: { item: Item; order: LaneOrder; repos: string[] }) {
  const { from, to, arrow } = laneSpan(item, order)
  const rails = order.others ? [...order.ids, 'others'] : order.ids
  return (
    <div className="lane-row">
      {rails.map((id, i) => <i key={id} className="rail" style={{ gridColumn: i + 1 }} />)}
      <article className={`hop ${useItemClass(item, repos)}`} style={{ gridColumn: `${from + 1} / ${to + 2}` }}>
        <div className="hop-head"><Who item={item} /><Time item={item} /></div>
        {arrow && <div className={`arrow ${arrow}`} />}
        <MessageBody item={item} />
      </article>
    </div>
  )
}

/** One lane per chosen person, and "Others" for the rest; a message stretches from its sender to its recipient. */
export function LanesView({ conversationId, items, people, repos }: { conversationId: string; items: Item[]; people: Person[]; repos: string[] }) {
  const [stored, setStored] = useStored(`lanes:${conversationId}`, '')
  const [choosing, setChoosing] = useState(false)
  const chooseButton = useRef<HTMLButtonElement>(null)
  const closeDialog = useCallback(() => setChoosing(false), [])

  const choice = useMemo(() => parseChoice(stored), [stored])
  const plan = useMemo(() => planLanes(people, choice), [people, choice])
  const { shown, rest, others } = plan
  const order = useMemo(() => ({ ids: shown.map((p) => p.id), others }), [shown, others])
  const visible = useMemo(() => items.filter((i) => hasLane(i, order)), [items, order])
  const hidden = items.length - visible.length

  const save = (next: LaneChoice | null) => setStored(next ? JSON.stringify(next) : '')
  const remove = (next: LaneChoice | null) => {
    save(next)
    // The pressed button is gone afterwards.
    chooseButton.current?.focus()
  }
  const heads = (
    <div className="lane-heads">
      {shown.map((p) => <LaneHead key={p.id} person={p} onRemove={shown.length > 1 ? () => remove(toggleLane(people, choice, p.id)) : undefined} />)}
      {others && <OthersHead people={rest} onRemove={() => remove(toggleOthers(people, choice))} />}
    </div>
  )
  return (
    <div className="lanes" style={{ '--lanes': shown.length + Number(others) } as React.CSSProperties}>
      <div className="lane-bar">
        <button ref={chooseButton} type="button" className="quiet" onClick={() => setChoosing(true)}>Choose lanes ({shown.length} of {people.length}{others && ' + Others'})</button>
        {hidden > 0 && <p role="status">{hidden} {hidden === 1 ? 'message is' : 'messages are'} hidden. <button type="button" className="quiet" onClick={() => remove(toggleOthers(people, choice))}>Show Others</button></p>}
      </div>
      {/* Hiding messages starts the list again, so that old ones don't count as new when they come back. */}
      <MessageList key={others || rest.length === 0 ? 'all' : order.ids.join()} items={visible} header={heads} render={(item) => <Hop item={item} order={order} repos={repos} />} />
      {choosing && <LaneDialog people={people} plan={plan} onToggle={(id) => save(toggleLane(people, choice, id))} onToggleOthers={() => save(toggleOthers(people, choice))} onClose={closeDialog} />}
    </div>
  )
}
