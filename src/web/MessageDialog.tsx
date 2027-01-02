import { useContext, useRef, useState } from 'react'
import { findSecrets } from '../shared/mask.ts'
import type { Item, Person } from '../shared/types.ts'
import { useAnswering } from './answering.ts'
import { AnswerPlaceHint } from './AnswerPlace.tsx'
import { send as request } from './api.ts'
import { EMPTY_DRAFT, sessionOf, withoutAnswer } from './draft.ts'
import type { Draft } from './draft.ts'
import { Who } from './Message.tsx'
import { MessageBody } from './MessageBody.tsx'
import { Modal } from './Modal.tsx'
import { DirectoryContext, PartyFace } from './people.tsx'
import { ReadyAnswers } from './ReadyAnswers.tsx'
import { SendBox } from './SendBox.tsx'
import { SentAnswer, WrittenAt } from './SentAnswer.tsx'
import { needsChoice, SessionChoice } from './SessionChoice.tsx'
import { useWriteTo } from './useWriteTo.ts'

interface Props { item: Item; /** Everything in the feed. */ feed: Item[]; /** Kept outside, so that it survives closing. */ draft: Draft; onDraft: (draft: Draft) => void; onClose: () => void; onShowInList: (id: string) => void }

const day = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long' })

/** One message with a place to answer it, wherever the user found it. */
export function MessageDialog({ item, feed, draft, onDraft, onClose, onShowInList }: Props) {
  const { states } = useContext(DirectoryContext)
  const { author, place } = useAnswering(item)
  const [failed, setFailed] = useState(false)
  const lastClick = useRef(0)
  const answers = feed.filter((i) => i.outgoing?.answers === item.id)
  const setAside = (aside: boolean) =>
    void request(aside ? 'PUT' : 'DELETE', `/api/items/${encodeURIComponent(item.id)}/aside`).then(() => setFailed(false), () => setFailed(true))
  const actions = (
    <>
      {item.forYou === 'open' && <button type="button" onClick={() => setAside(true)}>Not needed</button>}
      {item.aside && <button type="button" onClick={() => setAside(false)}>Still needed</button>}
      <button type="button" onClick={() => onShowInList(item.id)}>Show in list</button>
    </>
  )
  return (
    <Modal label="Message" className="dialog message-dialog" onClose={onClose}>
      <button type="button" className="close" aria-label="Close" onClick={onClose}>×</button>
      <div className="message-head"><PartyFace party={item.from} size={40} /><div><Who item={item} /><small>{item.dateOnly ? day.format(new Date(item.at)) : <WrittenAt at={item.at} />}</small></div></div>
      <MessageBody item={item} startsOpen actions={actions} answers={author && !draft.edits ? (shown) => (
        <ReadyAnswers item={item} shown={shown} session={sessionOf(item, states)} isAnswered={answers.some((a) => a.outgoing!.state !== 'failed')} draft={draft} onDraft={(d) => onDraft(withoutAnswer(d))} lastClick={lastClick} />
      ) : undefined} />
      <AnswerPlaceHint item={item} />
      {failed && <p className="error" role="alert">That did not work. Is EverTower running?</p>}
      {author && place?.place !== 'console' && <Answer {...{ item, feed, author, answers, draft, onDraft }} />}
    </Modal>
  )
}

function Answer({ item, feed, author, answers, draft, onDraft }: Pick<Props, 'item' | 'feed' | 'draft' | 'onDraft'> & { author: Person; answers: Item[] }) {
  const { session, busy, error, why, isReady, receiver, send } = useWriteTo(author, item, item, { draft, onDraft })
  const [warnsOfSecret, setWarnsOfSecret] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const canSend = isReady && receiver.session !== null
  const change = (next: Draft) => { setWarnsOfSecret(false); onDraft(next) }
  const submit = () => {
    if (!canSend) return
    if (findSecrets(draft.text).length > 0 && !warnsOfSecret) return setWarnsOfSecret(true)
    void send().then((ok) => { if (ok) change(draft.edits?.before ?? EMPTY_DRAFT) })
  }
  const keepOld = () => request('DELETE', `/api/messages/${encodeURIComponent(draft.edits!.id)}/edit`)
    .then(() => { setFailure(null); change(draft.edits!.before) }, (e: unknown) => setFailure(e instanceof Error ? e.message : String(e)))
  const isChoosing = needsChoice(receiver)
  const label = draft.edits ? 'Your new version for' : answers.length > 0 ? 'Write more to' : 'Your answer to'
  return (
    <>
      {answers.filter((a) => a.id !== draft.edits?.id).map((a) => <SentAnswer key={a.id} answer={a} asked={item} author={author} session={session} items={feed} draft={draft} onDraft={change} />)}
      <div className={item.forYou === 'open' ? 'decision' : 'decision calm'}>
        <label htmlFor="message-answer">{label} {author.name}</label>
        <SendBox id="message-answer" rows={3} maxLength={10_000} text={draft.text} placeholder={`Only ${author.name} gets this. Shift+Enter starts a new line.`} onText={(text) => change({ ...draft, text })} onEnter={() => { if (!warnsOfSecret) submit() }} />
        {isChoosing && <SessionChoice receiver={receiver} draft={draft} onDraft={change} />}
        {why && !isChoosing && <p className="hint">{why}</p>}
        {receiver.asleep && item.forYou !== 'open' && <p className="hint">{author.name} is offline. Sending wakes them up.</p>}
        {warnsOfSecret && <p className="error">This looks like it contains a password or key. The agent will see it.</p>}
        <div className="flow-row">
          <button type="button" className="primary" disabled={!canSend} onClick={(e) => { if (e.detail <= 1) submit() }}>{busy ? 'Sending…' : warnsOfSecret ? 'Send anyway' : 'Send'}</button>
          {draft.edits && !busy && <button type="button" className="button" onClick={() => void keepOld()}>Keep the old one</button>}
        </div>
        {(error ?? failure) && <p className="error" role="alert">{error ?? failure}</p>}
      </div>
    </>
  )
}
