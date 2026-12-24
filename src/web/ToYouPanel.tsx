import { useMemo } from 'react'
import { formatTime } from '../shared/profile.ts'
import type { Item } from '../shared/types.ts'
import { MessageBody } from './MessageBody.tsx'
import { MessageList } from './MessageList.tsx'
import { PartyFace, useParty } from './people.tsx'

interface Props { items: Item[]; onClose: () => void; onShow: (id: string) => void }

function Note({ item, onShow }: { item: Item; onShow: (id: string) => void }) {
  const from = useParty(item.from)
  const to = useParty(item.to)
  return (
    <div className={item.forYou === 'open' ? 'note for-you' : 'note'}>
      <PartyFace party={item.from} size={32} />
      <div className="note-head">
        <span><b>{from.name}</b>{item.to?.type === 'person' && ` to ${to.name}`}</span>
        {!item.dateOnly && <time dateTime={item.at}>{formatTime(item.at)}</time>}
      </div>
      <MessageBody item={item} actions={<button type="button" onClick={() => onShow(item.id)}>Show in list</button>} />
    </div>
  )
}

const isFinishedNote = (i: Item) => i.via === 'note' && i.forYou === 'done'

/** The conversation between the user and the agents, newest at the bottom. */
export function ToYouPanel({ items, onClose, onShow }: Props) {
  const finished = useMemo(() => items.filter(isFinishedNote), [items])
  const current = useMemo(() => items.filter((i) => !isFinishedNote(i) && i.forYou !== 'replaced'), [items])
  const header = finished.length > 0 && (
    <details>
      <summary>Done ({finished.length})</summary>
      {finished.map((i) => <Note key={i.id} item={i} onShow={onShow} />)}
    </details>
  )
  return (
    <aside className="to-you" aria-label="To you">
      <button type="button" className="close" aria-label="Close" onClick={onClose}>×</button>
      <h1>To you</h1>
      <MessageList items={current} label="Messages for you" empty="Nothing is waiting for you." header={header} render={(i) => <Note item={i} onShow={onShow} />} />
    </aside>
  )
}
