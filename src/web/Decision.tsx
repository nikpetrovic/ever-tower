import { useState } from 'react'
import { nextAfter } from '../shared/requests.ts'
import { resultOf, talkAbout } from '../shared/talk.ts'
import type { Task } from '../shared/tasks.ts'
import type { Item, Person } from '../shared/types.ts'
import { send as request } from './api.ts'
import { EMPTY_DRAFT } from './draft.ts'
import { MessageText } from './MessageText.tsx'
import { OutgoingState } from './OutgoingState.tsx'
import { Pending } from './Pending.tsx'
import { SendBox } from './SendBox.tsx'
import { WrittenAt } from './SentAnswer.tsx'
import { useWriteTo } from './useWriteTo.ts'

interface Props { task: Task; all: Task[]; items: Item[]; worker: Person | undefined }
interface BoxProps { task: Task; all: Task[]; /** What the page shows about the result. */ talk: string[]; text: string; onText: (text: string) => void; /** Asks the worker. */ ask?: { name: string; why: string | null; busy: boolean; isReady: boolean; hasAnswer: boolean; send: () => void } }

/** What the user says about a result before the next tasks start: a question for its worker, or the decision. */
export function Decision({ worker, ...props }: Props) {
  const [text, setText] = useState('')
  return worker ? <AskOrDecide {...props} worker={worker} /> : <Box task={props.task} all={props.all} talk={[]} text={text} onText={setText} />
}

function AskOrDecide({ task, all, items, worker }: Props & { worker: Person }) {
  const talk = talkAbout(task, all, items, worker.id)
  const about = talk.findLast((i) => !i.outgoing) ?? resultOf(task, items, worker.id)
  const { draft, setDraft, busy, error, why, isReady, send } = useWriteTo(worker, about, about)
  const last = talk.at(-1)
  /** How many messages there were when the user asked. */
  const [asked, setAsked] = useState<number | null>(null)
  const ask = () => {
    if (!isReady || why) return
    void send().then((ok) => {
      if (!ok) return
      setDraft(EMPTY_DRAFT)
      setAsked(talk.length)
    })
  }
  return (
    <div className="decision">
      {talk.length > 0 && (
        <section className="written" aria-label="Your questions about the result">
          <h5>Your questions about the result</h5>
          <ul>{talk.map((i) => <li key={i.id}><small><b>{i.outgoing ? 'You' : worker.name}</b>, <WrittenAt at={i.at} />{i.outgoing && <>. <OutgoingState item={i} outgoing={i.outgoing} /></>}</small><MessageText text={i.text} /></li>)}</ul>
          {last?.outgoing && <Pending message={last} person={worker} what="question" />}
        </section>
      )}
      {asked === talk.length && <small role="status">Sent to {worker.name}. Nothing has started. The answer appears here.</small>}
      <Box task={task} all={all} talk={talk.map((i) => i.id)} text={draft.text} onText={(text) => setDraft({ ...draft, text })} ask={{ name: worker.name, why, busy, isReady, hasAnswer: talk.some((i) => !i.outgoing), send: ask }} />
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  )
}

function Box({ task, all, talk, text, onText, ask }: BoxProps) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const decide = async () => {
    setBusy(true)
    setError(null)
    try {
      await request('POST', `/api/tasks/${encodeURIComponent(task.id)}/decision`, { text, seen: task.report, talk })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setBusy(false)
    }
  }
  const next = nextAfter(task, all)
  const names = next.map((t) => `“${t.title}”`).join(' and ')
  const many = next.length > 1
  const id = `decision-${task.id}`
  const box = (
    <>
      <label htmlFor={id}>{ask ? 'Your question or decision' : 'Your decision'}</label>
      {/* Enter only asks. Starting a task takes a click. */}
      <SendBox id={id} rows={3} maxLength={10_000} text={text} placeholder="Shift+Enter starts a new line." onText={onText} onEnter={() => ask?.send()} />
      <div className="flow-row">
        {ask && <button type="button" className="primary" disabled={!ask.isReady || ask.why !== null || busy} onClick={ask.send}>{ask.busy ? 'Sending…' : `Ask ${ask.name}`}</button>}
        <button type="button" className="button" disabled={busy || ask?.busy} onClick={() => void decide()}>Start the next task{many && 's'}{text.trim() && ' with this decision'}</button>
      </div>
      {ask?.why && <small>{ask.why}</small>}
      <small>{ask && `“Ask” sends your text only to ${ask.name}, and nothing starts. `}“Start” means you have decided: {names} {many ? 'begin' : 'begins'} as soon as {many ? 'their workers are' : 'its worker is'} free{text.trim() ? ', and your text goes along' : `, with the result${ask?.hasAnswer ? ' and the answers' : ''} as above`}.</small>
      {error && <p className="error" role="alert">{error}</p>}
    </>
  )
  return ask ? box : <div className="decision">{box}</div>
}
