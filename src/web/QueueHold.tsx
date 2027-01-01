import { useContext, useState } from 'react'
import { answerTo } from '../shared/answered.ts'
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

const when = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
const questionsText = (n: number) => (n === 1 ? '1 question' : `${n} questions`)

/** An open message that keeps its author from getting the next task. */
function Question({ item, author, items }: { item: Item; author: Person; items: Item[] }) {
  const { states } = useContext(DirectoryContext)
  const [answers, setAnswers] = useState(false)
  const [error, setError] = useState(false)
  const isHere = placeOf(item, states.find((s) => s.personId === author.id), toolOf(item, author))?.place !== 'console'
  const isAnswered = answerTo(items, item) !== undefined
  const putAside = () => send('PUT', `/api/items/${encodeURIComponent(item.id)}/aside`).then(() => setError(false), () => setError(true))
  return (
    <li>
      <small>{author.name}, <time dateTime={item.at}>{when.format(new Date(item.at))}</time></small>
      <MessageBody item={item} actions={!isAnswered && <>
        {isHere && !author.former && <button type="button" aria-expanded={answers} onClick={() => setAnswers(!answers)}>Answer</button>}
        <button type="button" onClick={() => void putAside()}>Not needed</button>
      </>} />
      {!isAnswered && <AnswerPlaceHint item={item} />}
      {(answers || isAnswered) && <TaskAnswer worker={author} items={items} question={item} />}
      {error && <p className="error" role="alert">That did not work. Is EverTower running?</p>}
    </li>
  )
}

interface Props { holdUp: HoldUp; items: Item[]; people: Person[]; onMeet: () => void }

/** Every reason why nothing starts, and what the user can do about it right here. */
export const QueueHold = ({ holdUp, ...rest }: Props) => [holdUp, ...(holdUp.more ?? [])].map((h) => <Reason key={h.kind} holdUp={h} {...rest} />)

function Reason({ holdUp: { kind, text, personId, questions = [] }, items, people, onMeet }: Props) {
  const { states, showSessions } = useContext(DirectoryContext)
  const person = people.find((p) => p.id === personId)
  const state = states.find((s) => s.personId === personId)
  // The lane names the other task itself, and the list at the top says what to do about it.
  if (kind === 'before' || kind === 'decision') return null
  if (kind === 'asking' && person) {
    const asked = questions.flatMap((id) => items.find((i) => i.id === id) ?? [])
    const left = questions.length - asked.filter((i) => answerTo(items, i)).length
    return (
      <section className="queue-hold questions" aria-label="What holds the queue">
        <h3>{left > 0 ? `Nothing starts: ${person.name} has ${questionsText(left)} for you` : `Nothing starts yet: ${person.name} has your answer and still has to go on from there`}</h3>
        <ul>{asked.map((i) => <Question key={i.id} item={i} author={person} items={items} />)}</ul>
      </section>
    )
  }
  const asleep = kind === 'closed' ? state?.asleep : undefined
  return (
    <div className="queue-hold">
      <span className="sign after">Waiting: {text}</span>
      {asleep && /^[0-9a-f-]+$/.test(asleep.sessionId) && <p>To start {person?.name ?? 'the worker'}, run this in a terminal, in the folder of {person?.repo ?? 'the project'}:<br /><code>{resumeCommand(person?.tool ?? 'claude', asleep.sessionId)}</code> <CopyButton text={resumeCommand(person?.tool ?? 'claude', asleep.sessionId)} /></p>}
      {kind === 'sessions' && person && <button type="button" className="button" onClick={() => showSessions?.(person.id)}>Choose which one stays</button>}
      {kind === 'none' && <button type="button" className="quiet" onClick={onMeet}>New candidate</button>}
    </div>
  )
}
