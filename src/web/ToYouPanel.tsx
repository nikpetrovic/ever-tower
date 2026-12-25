import { useContext, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { placeOf } from '../shared/asks.ts'
import { gather } from '../shared/broadcast.ts'
import { formatTime } from '../shared/profile.ts'
import { ownWords, shorten } from '../shared/short.ts'
import { withoutEveryone } from '../shared/tags.ts'
import type { Item } from '../shared/types.ts'
import { AnswerPlaceHint } from './AnswerPlace.tsx'
import { send } from './api.ts'
import { Composer } from './Composer.tsx'
import { hasContent, withAnswer, withOldMessage } from './draft.ts'
import type { Draft } from './draft.ts'
import { Labels } from './Labels.tsx'
import { MessageBody } from './MessageBody.tsx'
import { MessageList } from './MessageList.tsx'
import { MessageText } from './MessageText.tsx'
import { OutgoingState } from './OutgoingState.tsx'
import { DirectoryContext, PartyFace, useParty, useRecipients } from './people.tsx'
import { ReadyAnswers } from './ReadyAnswers.tsx'
import { RemoveMessage } from './RemoveMessage.tsx'
import { ResizablePanel } from './ResizablePanel.tsx'

interface Props { items: Item[]; /** Everything in the feed. */ feed: Item[]; draft: Draft; onDraft: (draft: Draft) => void; onClose: () => void; onShow: (id: string) => void }

function Note({ item, actions, answers }: { item: Item; actions: ReactNode; answers: (asksAreVisible: boolean) => ReactNode }) {
  const from = useParty(item.from)
  const recipients = useRecipients(item)
  const colour = item.forYou === 'open' ? ' for-you' : item.outgoing ? ' mine' : ''
  return (
    <div className={`note${colour}`}>
      <PartyFace party={item.from} size={32} />
      <div className="note-head">
        <span><b>{from.name}</b>{item.to?.type === 'person' && ` to ${recipients}`}</span>
        {!item.dateOnly && <time dateTime={item.at}>{formatTime(item.at)}</time>}
      </div>
      {item.outgoing ? <OutgoingState item={item} outgoing={item.outgoing} /> : <div className="labels"><Labels item={item} /></div>}
      <MessageBody item={item} actions={actions} answers={answers} />
      <AnswerPlaceHint item={item} />
    </div>
  )
}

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
  const [failed, setFailed] = useState(false)
  const last = current.findLast((i) => i.outgoing)
  /** What was sent before the panel was opened isn't news. */
  const [lastBefore] = useState(last?.id)
  const { people, states } = useContext(DirectoryContext)
  const sessionOf = (i: Item) => (i.sessionId ? states.flatMap((s) => s.consoles ?? []).find((c) => c.sessionId === i.sessionId)?.name : undefined)
  const lastClick = useRef(0)
  const isAnswered = (i: Item) => feed.some((x) => x.outgoing?.answers === i.id && x.outgoing.state !== 'failed')
  const isLost = (i: Item): boolean => i.copies?.some(isLost) ?? (i.outgoing?.state === 'failed' || i.outgoing?.state === 'unknown')
  /** Only for those who didn't get it. */
  const again = (i: Item): Item => {
    if (!i.copies) return i
    if (!i.outgoing?.audience) return i.copies.find(isLost) ?? i
    const lost = i.copies.filter(isLost).flatMap((c) => people.filter((p) => c.to?.type === 'person' && c.to.personId === p.id))
    return { ...i, text: [...lost.map((p) => `@${p.name}`), withoutEveryone(i.text)].join(' ') }
  }
  const placeFor = ({ from, ...i }: Item) => {
    if (from.type !== 'person') return null
    return placeOf({ from, ...i }, states.find((s) => s.personId === from.personId), people.find((p) => p.id === from.personId)?.tool)
  }
  /** A question of a closed session can't be answered here, so nothing waits for it. */
  const waitsForYou = (i: Item) => i.from.type === 'person' && i.forYou === 'open' && placeFor(i)?.why !== 'closed'
  const setAside = (i: Item, aside: boolean) =>
    send(aside ? 'PUT' : 'DELETE', `/api/items/${encodeURIComponent(i.id)}/aside`).then(() => setFailed(false), () => setFailed(true))
  const note = (i: Item) => (
    <Note key={i.id} item={i} answers={(visible) => <ReadyAnswers item={i} asksAreVisible={visible} session={sessionOf(i)} isAnswered={isAnswered(i)} draft={draft} onDraft={onDraft} lastClick={lastClick} />} actions={<>
      {i.from.type === 'person' && placeFor(i)?.place !== 'console' && <button type="button" onClick={() => onDraft(withAnswer(draft, i, sessionOf(i)))}>Answer</button>}
      {i.forYou === 'open' && <button type="button" onClick={() => void setAside(i, true)}>Not needed</button>}
      {i.aside && <button type="button" onClick={() => void setAside(i, false)}>Still needed</button>}
      {isLost(i) && <button type="button" onClick={() => onDraft(withOldMessage(draft, again(i)))}>Write again</button>}
      <button type="button" onClick={() => onShow(firstCopy(i).id)}>Show in list</button>
      <RemoveMessage item={i} />
    </>} />
  )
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
      {failed && <p className="error" role="alert">That did not work. Is EverTower running?</p>}
      {last && last.id !== lastBefore && !hasContent(draft) && <LastSent item={last} />}
      <Composer feed={feed} draft={draft} onDraft={onDraft} />
    </ResizablePanel>
  )
}
