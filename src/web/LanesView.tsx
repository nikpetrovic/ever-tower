import type { Item, Person } from '../shared/types.ts'
import { laneSpan } from './lanes.ts'
import { Time, useItemClass, Who } from './Message.tsx'
import { MessageList } from './MessageList.tsx'
import { MessageBody } from './MessageBody.tsx'
import { StatusTag } from './Consoles.tsx'
import { PersonButton, useActivity } from './people.tsx'

function Hop({ item, order, repos }: { item: Item; order: string[]; repos: string[] }) {
  const { from, to, arrow } = laneSpan(item, order)
  return (
    <div className="lane-row">
      {order.map((id, i) => <i key={id} className="rail" style={{ gridColumn: i + 1 }} />)}
      <article className={`hop ${useItemClass(item, repos)}`} style={{ gridColumn: `${from + 1} / ${to + 2}` }}>
        <div className="hop-head"><Who item={item} /><Time item={item} /></div>
        {arrow && <div className={`arrow ${arrow}`} />}
        <MessageBody item={item} />
      </article>
    </div>
  )
}

/** Always the same three rows, so that nothing jumps when someone starts working. */
function LaneHead({ person }: { person: Person }) {
  const { status, sessions } = useActivity(person.id)
  const names = sessions.join(', ')
  return (
    <div className="lane">
      <PersonButton person={person} size={42} />
      <div className="lane-text">
        <b className="lane-row-text">{person.name}</b>
        <div className="lane-row-text" title={names || undefined}><StatusTag status={status} />{names && <small>{names}</small>}</div>
        <small className="lane-row-text">{person.repo} {person.role}</small>
      </div>
    </div>
  )
}

/** One lane per person; a message stretches from its sender to its recipient. */
export function LanesView({ items, people, repos }: { items: Item[]; people: Person[]; repos: string[] }) {
  const order = people.map((p) => p.id)
  const heads = (
    <div className="lane-heads">
      {people.map((p) => <LaneHead key={p.id} person={p} />)}
    </div>
  )
  return (
    <div className="lanes" style={{ '--lanes': people.length } as React.CSSProperties}>
      <MessageList items={items} header={heads} render={(item) => <Hop item={item} order={order} repos={repos} />} />
    </div>
  )
}
