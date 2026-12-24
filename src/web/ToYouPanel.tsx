import type { Item } from '../shared/types.ts'
import { MessageBody } from './MessageBody.tsx'
import { PartyFace, useParty } from './people.tsx'

const date = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' })
const dateTime = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

interface Props { items: Item[]; onClose: () => void; onShow: (id: string) => void }

function Note({ item, onShow }: { item: Item; onShow: (id: string) => void }) {
  const { name } = useParty(item.from)
  return (
    <li className={item.forYou === 'open' ? 'for-you' : undefined}>
      <PartyFace party={item.from} size={32} />
      <div className="note-head"><b>{name}</b><time dateTime={item.at}>{(item.dateOnly ? date : dateTime).format(new Date(item.at))}</time></div>
      <MessageBody item={item} actions={<button type="button" onClick={() => onShow(item.id)}>Show in list</button>} />
    </li>
  )
}

/** Everything the agents need from the user, in one place. */
export function ToYouPanel({ items, onClose, onShow }: Props) {
  const newestFirst = items.toReversed()
  const open = newestFirst.filter((i) => i.forYou === 'open')
  const done = newestFirst.filter((i) => i.forYou === 'done')
  return (
    <aside className="to-you" aria-label="To you">
      <button type="button" className="close" aria-label="Close" onClick={onClose}>×</button>
      <h1>To you</h1>
      {open.length === 0 && <p className="role">Nothing is waiting for you.</p>}
      <ul>{open.map((i) => <Note key={i.id} item={i} onShow={onShow} />)}</ul>
      {done.length > 0 && (
        <details>
          <summary>Done ({done.length})</summary>
          <ul>{done.map((i) => <Note key={i.id} item={i} onShow={onShow} />)}</ul>
        </details>
      )}
    </aside>
  )
}
