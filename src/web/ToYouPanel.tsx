import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { gather } from '../shared/broadcast.ts'
import { ownWords, shorten } from '../shared/short.ts'
import type { Item } from '../shared/types.ts'
import { AtWork } from './AtWork.tsx'
import { Composer } from './Composer.tsx'
import { hasContent } from './draft.ts'
import type { Draft } from './draft.ts'
import { MessageList } from './MessageList.tsx'
import { MessageText } from './MessageText.tsx'
import { useNotes } from './Note.tsx'
import { DirectoryContext, useRecipients } from './people.tsx'
import { ResizablePanel } from './ResizablePanel.tsx'

interface Props { items: Item[]; /** Everything in the feed. */ feed: Item[]; /** The message to go to, which may also be one between agents. */ asked: { id: string } | null; draft: Draft; onDraft: (draft: Draft) => void; onClose: () => void; onShow: (id: string) => void }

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
export function ToYouPanel({ items: forYou, feed, asked, draft, onDraft, onClose, onShow }: Props) {
  const { people } = useContext(DirectoryContext)
  const isAsked = (i: Item) => asked !== null && (i.id === asked.id || i.copies?.some((c) => c.id === asked.id) === true)
  const items = useMemo(() => {
    const extra = forYou.some(isAsked) ? undefined : feed.find(isAsked)
    return extra ? [...forYou, extra].toSorted((a, b) => a.at.localeCompare(b.at)) : forYou
  }, [forYou, feed, asked])
  const finished = useMemo(() => items.filter((i) => isFinishedNote(i) && !isAsked(i)), [items, asked])
  const current = useMemo(() => gather(items, { tagged: true }).filter((i) => isAsked(i) || (!isFinishedNote(i) && (i.forYou !== 'replaced' || i.kind === 'closing'))), [items, asked])
  const [shown, setShown] = useState<typeof asked>(null)
  const markShown = useCallback(() => setShown(asked), [asked])
  const target = shown === asked ? null : current.find(isAsked)?.id
  const author = feed.find(isAsked)?.from
  const talksWith = author?.type === 'person' ? people.filter((p) => p.id === author.personId) : []
  // The text box only takes the cursor by itself when it was there before.
  const composer = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const box = composer.current?.querySelector('textarea')
    if (!asked || !box || !draft.answers) return
    box.focus({ preventScroll: true })
    box.setSelectionRange(box.value.length, box.value.length)
  }, [asked])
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
      <MessageList items={current} label="Messages for you" empty="Nothing is waiting for you." header={header} render={note} waitsFor={waitsForYou} placeKey="toYouPlace" answering={draft.answers?.itemId}
        target={target} onTargetShown={markShown} endAfterSending={asked !== null && last?.outgoing?.answers === asked.id} />
      {talksWith.length > 0 && <AtWork people={talksWith} />}
      {failure}
      {last && last.id !== lastBefore && !hasContent(draft) && <LastSent item={last} />}
      <div ref={composer}><Composer feed={feed} draft={draft} onDraft={onDraft} /></div>
    </ResizablePanel>
  )
}
