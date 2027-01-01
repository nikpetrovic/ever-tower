import { useContext, useState } from 'react'
import { answerTo, lastTryFor } from '../shared/answered.ts'
import type { Item, Person } from '../shared/types.ts'
import { TASK_MESSAGE } from '../shared/tasks.ts'
import { send as request } from './api.ts'
import { EMPTY_DRAFT, receiverFor } from './draft.ts'
import type { Draft } from './draft.ts'
import { MessageText } from './MessageText.tsx'
import { OutgoingState } from './OutgoingState.tsx'
import { DirectoryContext } from './people.tsx'
import { NeededDone } from './NeededDone.tsx'
import { SendBox } from './SendBox.tsx'
import { SentAnswer, WrittenAt } from './SentAnswer.tsx'
import { useSend } from './useSend.ts'

interface Props {
  worker: Person; items: Item[]
  /** Without one, the last thing they asked. */ question?: Item
  /** When their task began: what they said before doesn't belong to it. */ since?: string | null
  /** When it was done. */ until?: string | null
  /** Whether the task needs the user, its worker has stopped without a question, is at work, or has finished. */ state?: 'asks' | 'paused' | 'works' | 'done'
}

const SHOWN_AT_FIRST = 3
const isTo = (i: Item, worker: Person) => i.to?.type === 'person' && i.to.personId === worker.id

/** Everything the user wrote to the worker during the task, so that nobody has to remember it. */
function Written({ worker, items, since, until }: Props) {
  const [showsAll, setShowsAll] = useState(false)
  const all = items.filter((i) => i.outgoing && !i.outgoing.audience && isTo(i, worker) && !i.id.startsWith(TASK_MESSAGE) && i.at > since! && (!until || i.at <= until)).toSorted((a, b) => a.at.localeCompare(b.at))
  if (all.length === 0) return null
  return (
    <section className="written" aria-label="What you wrote">
      <h5>What you wrote</h5>
      {all.length > SHOWN_AT_FIRST && !showsAll && <button type="button" className="quiet" onClick={() => setShowsAll(true)}>Show all {all.length}</button>}
      <ul>{(showsAll ? all : all.slice(-SHOWN_AT_FIRST)).map((i) => <li key={i.id}><small><WrittenAt at={i.at} />. <OutgoingState item={i} outgoing={i.outgoing!} /></small><MessageText text={i.text} /></li>)}</ul>
    </section>
  )
}

/** Answers the worker of a task, and then shows what was answered. */
export function TaskAnswer(props: Props) {
  const { worker, items, question, since, state } = props
  if (state === 'done') return since ? <Written {...props} /> : null
  // The newest one has a place of its own as long as it is the answer.
  const said = items.filter((i) => i.kind === 'closing' && i.from.type === 'person' && i.from.personId === worker.id && (!since || i.at > since)).toSorted((a, b) => a.at.localeCompare(b.at))
  const about = question ?? said.findLast((i) => i.forYou === 'open') ?? said.at(-1)
  const answer = about && answerTo(items, about)
  return (
    <>
      <AnswerBox {...props} about={about} answer={answer} />
      {!question && since && <Written {...props} items={items.filter((i) => i !== answer)} />}
    </>
  )
}

function AnswerBox({ worker, items, question, about, answer, state = 'asks' }: Props & { /** What the user's words are about, also when nothing was asked. */ about: Item | undefined; answer: Item | undefined }) {
  const { states, people } = useContext(DirectoryContext)
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT)
  /** Shown until it comes back from EverTower. */
  const [sent, setSent] = useState<{ moment: string; text: string } | null>(null)
  const [isWriting, setWriting] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const asked = about && (question || about.forYou === 'open') ? about : undefined
  const lastTry = about && lastTryFor(items, about)
  const session = states.find((s) => s.personId === worker.id)?.consoles?.find((c) => c.sessionId === about?.sessionId)?.name
  const full: Draft = draft.edits ? draft : { ...draft, answers: asked ? { itemId: asked.id, personId: worker.id, quote: '' } : null, sessions: session ? { [worker.id]: session } : {} }
  const { busy, error, send } = useSend(full, people, setDraft, { isChat: true, ...(about?.chat && { chat: about.chat }) })
  const receiver = receiverFor(worker, full, states)
  const why = receiver.blocked ?? (receiver.session !== null ? null : receiver.sessions.length > 1 ? `${worker.name} has several sessions open. Answer in your conversation, where you can choose one.` : `${worker.name} isn’t running.`)
  const isReady = !busy && draft.text.trim() !== ''
  /** Changes with every question and every try, so that a new one gets a new text box. */
  const moment = `${about?.id} ${lastTry?.id} ${lastTry?.outgoing?.state === 'failed'}`
  const submit = () => {
    if (!isReady) return
    void send([receiver]).then((ok) => {
      if (!ok) return
      setDraft(EMPTY_DRAFT)
      setSent({ moment, text: draft.text })
      setWriting(false)
    })
  }
  const keepOld = () => request('DELETE', `/api/messages/${encodeURIComponent(draft.edits!.id)}/edit`)
    .then(() => { setFailure(null); setDraft(EMPTY_DRAFT) }, (e: unknown) => setFailure(e instanceof Error ? e.message : String(e)))

  if (answer && about && !draft.edits) return <SentAnswer answer={answer} asked={about} author={worker} session={session} items={items} draft={draft} onDraft={setDraft} />
  if (sent?.moment === moment) return <div className="sent-answer" role="group" aria-label="Your answer"><MessageText text={sent.text} /><small role="status">Sent. {worker.name} goes on as soon as the answer is read.</small></div>
  if (state === 'works' && !draft.edits && !lastTry) return null
  if (state === 'paused' && !isWriting && !draft.edits && !lastTry) {
    return <p className="paused">Paused, no question for you. <button type="button" className="quiet" onClick={() => setWriting(true)}>Write to {worker.name}</button></p>
  }
  if (why) return <p className="hint">{why}</p>
  const id = `answer-${question?.id ?? worker.id}`
  return (
    <div className="decision">
      {asked && !question && !draft.edits && <NeededDone item={asked} />}
      {lastTry && question && !draft.edits && <small>Your last message: <OutgoingState item={lastTry} outgoing={lastTry.outgoing!} /></small>}
      <label htmlFor={id}>Your {asked || state === 'asks' ? 'answer' : 'message'} to {worker.name}</label>
      <SendBox id={id} rows={3} maxLength={10_000} text={draft.text} placeholder="Shift+Enter starts a new line." onText={(text) => setDraft({ ...draft, text })} onEnter={submit} />
      <div className="flow-row">
        <button type="button" className="primary" disabled={!isReady} onClick={submit}>{busy ? 'Sending…' : 'Send'}</button>
        {draft.edits && !busy && <button type="button" className="button" onClick={() => void keepOld()}>Keep the old one</button>}
      </div>
      <small>If {worker.name} asks for an approval in the console, you have to give it there.</small>
      {(error ?? failure) && <p className="error" role="alert">{error ?? failure}</p>}
    </div>
  )
}
