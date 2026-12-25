import { useMemo, useState } from 'react'
import { gather } from '../shared/broadcast.ts'
import { ownWords, shorten } from '../shared/short.ts'
import type { Item } from '../shared/types.ts'
import { Composer } from './Composer.tsx'
import { hasContent } from './draft.ts'
import type { Draft } from './draft.ts'
import { MessageList } from './MessageList.tsx'
import { MessageText } from './MessageText.tsx'
import { useNotes } from './Note.tsx'
import { useRecipients } from './people.tsx'
import { ResizablePanel } from './ResizablePanel.tsx'

interface Props { items: Item[]; /** Everything in the feed. */ feed: Item[]; draft: Draft; onDraft: (draft: Draft) => void; onClose: () => void; onShow: (id: string) => void }

const LAST_LENGTH = 120

/** After an answer the list goes to the next question, so what was sent may be out of sight. */
function LastSent({ item }: { item: Item }) {
  const recipients = useRecipients(item)
  return <div className="last-sent" role="status" aria-label="Your last message"><b>You</b> to {recipients}: <MessageText text={shorten(ownWords(item.text), LAST_LENGTH)} /></div>
}

/** The feed keeps one message per tagged agent, because each has its own lane. */
const firstCopy = (i: Item): Item => (i.outgoing?.audience ? i : i.copies?.[0] ?? i)

const isFinishedNote = (i: Item) => i.via === 'note' && i.forYou === 'done'

/** The conversation between the user and the agents, newest at the bottom. */
export function ToYouPanel({ items, feed, draft, onDraft, onClose, onShow }: Props) {
  const finished = useMemo(() => items.filter(isFinishedNote), [items])
  const current = useMemo(() => gather(items, { tagged: true }).filter((i) => !isFinishedNote(i) && (i.forYou !== 'replaced' || i.kind === 'closing')), [items])
  const last = current.findLast((i) => i.outgoing)
  /** What was sent before the panel was opened isn't news. */
  const [lastBefore] = useState(last?.id)
  const { note, waitsForYou, failure } = useNotes({ feed, draft, onDraft, onShow: (i) => onShow(firstCopy(i).id) })
  const header = finished.length > 0 && (
    <details>
      <summary>Done ({finished.length})</summary>
      {finished.map(note)}
    </details>
  )
  return (
    <ResizablePanel className="to-you" label="To you">
      <button type="button" className="close" aria-label="Close" onClick={onClose}>×</button>
      <h1>To you</h1>
      <MessageList items={current} label="Messages for you" empty="Nothing is waiting for you." header={header} render={note} waitsFor={waitsForYou} placeKey="toYouPlace" answering={draft.answers?.itemId} />
      {failure}
      {last && last.id !== lastBefore && !hasContent(draft) && <LastSent item={last} />}
      <Composer feed={feed} draft={draft} onDraft={onDraft} />
    </ResizablePanel>
  )
}
