import { useContext, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { placeOf, toolOf } from '../shared/asks.ts'
import { formatTime } from '../shared/profile.ts'
import { withoutEveryone } from '../shared/tags.ts'
import type { Item } from '../shared/types.ts'
import { AnswerPlaceHint } from './AnswerPlace.tsx'
import { send } from './api.ts'
import { EditMessage } from './EditMessage.tsx'
import { withAnswer, withOldMessage } from './draft.ts'
import type { Draft } from './draft.ts'
import { Labels } from './Labels.tsx'
import { MessageBody } from './MessageBody.tsx'
import type { Shown } from './MessageBody.tsx'
import { OutgoingState } from './OutgoingState.tsx'
import { DirectoryContext, PartyFace, useParty, useRecipients } from './people.tsx'
import { ReadyAnswers } from './ReadyAnswers.tsx'
import { RemoveMessage } from './RemoveMessage.tsx'

interface NoteProps { item: Item; /** How many agents get what is written here. Those who got a message are named when it were fewer. */ size: number; actions: ReactNode; answers: (shown: Shown) => ReactNode }

function Note({ item, size, actions, answers }: NoteProps) {
  const from = useParty(item.from)
  const recipients = useRecipients(item)
  const colour = item.forYou === 'open' ? ' for-you' : item.outgoing ? ' mine' : ''
  const isToAll = (item.copies?.length ?? 1) >= size
  return (
    <div className={`note${colour}`}>
      <PartyFace party={item.from} size={32} />
      <div className="note-head">
        <span><b>{from.name}</b>{item.to?.type === 'person' && !isToAll && ` to ${recipients}`}</span>
        {!item.dateOnly && <time dateTime={item.at}>{formatTime(item.at)}</time>}
      </div>
      {item.outgoing ? <OutgoingState item={item} outgoing={item.outgoing} /> : <div className="labels"><Labels item={item} /></div>}
      <MessageBody item={item} actions={actions} answers={answers} />
      <AnswerPlaceHint item={item} />
    </div>
  )
}

const isLost = (i: Item): boolean => i.copies?.some(isLost) ?? (i.outgoing?.state === 'failed' || i.outgoing?.state === 'unknown')
const receiverOf = ({ to }: Item) => (to?.type === 'person' ? [to.personId] : [])

interface Options { feed: Item[]; draft: Draft; onDraft: (draft: Draft) => void; /** Not in a chat, which is all there is to see. */ onShow?: (item: Item) => void; /** Number of members, in a chat. */ chatSize?: number }

/** What the user can do with a message, the same in the panel and in a chat. */
export function useNotes({ feed, draft, onDraft, onShow, chatSize }: Options) {
  const { people, everyone, states } = useContext(DirectoryContext)
  const [failed, setFailed] = useState(false)
  const lastClick = useRef(0)
  const sessionOf = (i: Item) => (i.sessionId ? states.flatMap((s) => s.consoles ?? []).find((c) => c.sessionId === i.sessionId)?.name : undefined)
  const isAnswered = (i: Item) => feed.some((x) => x.outgoing?.answers === i.id && x.outgoing.state !== 'failed')
  /** Only for those who didn't get it. */
  const again = (i: Item): Draft => {
    const copies = (i.copies ?? [i]).filter(isLost)
    if (chatSize !== undefined) return { ...withOldMessage(draft, i), only: copies.flatMap(receiverOf) }
    if (!i.copies || !i.outgoing?.audience) return withOldMessage(draft, copies[0] ?? i)
    const lost = copies.flatMap((c) => people.filter((p) => receiverOf(c).includes(p.id)))
    return withOldMessage(draft, { ...i, text: [...lost.map((p) => `@${p.name}`), withoutEveryone(i.text)].join(' ') })
  }
  const placeFor = ({ from, ...i }: Item) => {
    if (from.type !== 'person') return null
    return placeOf({ from, ...i }, states.find((s) => s.personId === from.personId), toolOf(i, everyone.find((p) => p.id === from.personId)))
  }
  /** A question of a closed session can't be answered here, so nothing waits for it. */
  const waitsForYou = (i: Item) => i.from.type === 'person' && i.forYou === 'open' && placeFor(i)?.why !== 'closed'
  /** Someone former gets nothing any more, also no answer to an older message. */
  const canAnswer = ({ from }: Item) => from.type === 'person' && people.some((p) => p.id === from.personId)
  const setAside = (i: Item, aside: boolean) =>
    send(aside ? 'PUT' : 'DELETE', `/api/items/${encodeURIComponent(i.id)}/aside`).then(() => setFailed(false), () => setFailed(true))
  const note = (i: Item) => (
    <Note key={i.id} item={i} size={chatSize ?? Infinity} answers={(shown) => !draft.edits && <ReadyAnswers item={i} shown={shown} session={sessionOf(i)} isAnswered={isAnswered(i)} draft={draft} onDraft={onDraft} lastClick={lastClick} />} actions={<>
      {!draft.edits && canAnswer(i) && placeFor(i)?.place !== 'console' && <button type="button" onClick={() => onDraft(withAnswer(draft, i, sessionOf(i)))}>Answer</button>}
      {i.forYou === 'open' && <button type="button" onClick={() => void setAside(i, true)}>Not needed</button>}
      {i.aside && <button type="button" onClick={() => void setAside(i, false)}>Still needed</button>}
      <EditMessage item={i} feed={feed} draft={draft} onDraft={onDraft} chatSize={chatSize} />
      {!draft.edits && isLost(i) && !(i.copies ?? [i]).some((c) => c.outgoing?.editing || c.outgoing?.edited && c.outgoing.canEdit) && <button type="button" onClick={() => onDraft(again(i))}>Write again</button>}
      {onShow && <button type="button" onClick={() => onShow(i)}>Show in list</button>}
      <RemoveMessage item={i} />
    </>} />
  )
  return { note, waitsForYou, failure: failed && <p className="error" role="alert">That did not work. Is EverTower running?</p> }
}
