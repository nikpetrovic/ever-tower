import { useContext, useState } from 'react'
import { placeOf, toolOf } from '../shared/asks.ts'
import type { HoldUp } from '../shared/holdUps.ts'
import { resumeCommand } from '../shared/tools.ts'
import type { Item, Person } from '../shared/types.ts'
import { AnswerPlaceHint } from './AnswerPlace.tsx'
import { send } from './api.ts'
import { CopyButton } from './Consoles.tsx'
import { MessageBody } from './MessageBody.tsx'
import { DirectoryContext } from './people.tsx'
import { TaskAnswer } from './TaskAnswer.tsx'
import type { TasksPlace } from './usePage.ts'

const when = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
const questionsText = (n: number) => (n === 1 ? '1 question' : `${n} questions`)

/** An open message that keeps its author from getting the next task. */
function Question({ item, author, items }: { item: Item; author: Person; items: Item[] }) {
  const { states } = useContext(DirectoryContext)
  const [answers, setAnswers] = useState(false)
  const [error, setError] = useState(false)
  const isHere = placeOf(item, states.find((s) => s.personId === author.id), toolOf(item, author))?.place !== 'console'
  const putAside = () => send('PUT', `/api/items/${encodeURIComponent(item.id)}/aside`).then(() => setError(false), () => setError(true))
  return (
    <li>
      <small>{author.name}, <time dateTime={item.at}>{when.format(new Date(item.at))}</time></small>
      <MessageBody item={item} actions={<>
        {isHere && !author.former && <button type="button" aria-expanded={answers} onClick={() => setAnswers(!answers)}>Answer</button>}
        <button type="button" onClick={() => void putAside()}>Not needed</button>
      </>} />
      <AnswerPlaceHint item={item} />
      {answers && <TaskAnswer worker={author} items={items} question={item} />}
      {error && <p className="error" role="alert">That did not work. Is EverTower running?</p>}
    </li>
  )
}

interface Props { holdUp: HoldUp; items: Item[]; people: Person[]; isOpen: boolean; onOpen: () => void; onPlace: (place: TasksPlace) => void; onMeet: () => void }

/** Why nothing starts, and what the user can do about it right here. */
export function QueueHold({ holdUp: { kind, text, personId, questions = [], cause }, items, people, isOpen, onOpen, onPlace, onMeet }: Props) {
  const { states } = useContext(DirectoryContext)
  const person = people.find((p) => p.id === personId)
  const state = states.find((s) => s.personId === personId)
  if (kind === 'before' || kind === 'decision') {
    return cause ? <p className="queue-hold">{cause.text} <button type="button" className="quiet" onClick={() => onPlace({ project: cause.repo, ...(cause.task && { task: cause.task }) })}>Go to it</button></p> : null
  }
  if (kind === 'asking' && person) {
    const count = questionsText(questions.length)
    if (!isOpen) return <p className="queue-hold"><button type="button" className="sign you" onClick={onOpen}>{count} from {person.name} hold{questions.length === 1 ? 's' : ''} the queue</button></p>
    return (
      <section className="queue-hold questions" aria-label="What holds the queue">
        <h3>Nothing starts: {person.name} has {count} for you</h3>
        <ul>{questions.flatMap((id) => items.find((i) => i.id === id) ?? []).map((i) => <Question key={i.id} item={i} author={person} items={items} />)}</ul>
      </section>
    )
  }
  const asleep = kind === 'closed' ? state?.asleep : undefined
  return (
    <div className="queue-hold">
      <span className="sign after">Waiting: {text}</span>
      {asleep && /^[0-9a-f-]+$/.test(asleep.sessionId) && <p>To start {person?.name ?? 'the worker'}, run this in a terminal, in the folder of {person?.repo ?? 'the project'}:<br /><code>{resumeCommand(person?.tool ?? 'claude', asleep.sessionId)}</code> <CopyButton text={resumeCommand(person?.tool ?? 'claude', asleep.sessionId)} /></p>}
      {kind === 'sessions' && state?.consoles && <p>Open now: {new Intl.ListFormat('en').format(state.consoles.map((c) => c.name))}.</p>}
      {kind === 'none' && <button type="button" className="quiet" onClick={onMeet}>New candidate</button>}
    </div>
  )
}
