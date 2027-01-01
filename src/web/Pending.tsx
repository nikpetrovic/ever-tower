import { useContext, useEffect, useState } from 'react'
import { agoText } from '../shared/waiting.ts'
import type { Item, Outgoing, Person, Status } from '../shared/types.ts'
import { DirectoryContext, Face } from './people.tsx'

const TICK_MS = 15_000

/** What happens with a message that has no answer yet. Dots only when something moves. */
function stageOf(name: string, what: string, state: Outgoing['state'], status: Status): { text: string; moves: boolean } {
  const still = (text: string) => ({ text, moves: false })
  if (status === 'offline') return still(`${name} isn’t running at the moment.`)
  if (status === 'waiting') return still(`${name} waits for you in the console.`)
  if (state === 'sending') return { text: `Your ${what} is on its way to ${name}.`, moves: true }
  if (status === 'working') return { text: state === 'read' ? `${name} is working on your ${what}.` : `${name} is busy and reads your ${what} after the current step.`, moves: true }
  return still(state === 'read' ? `${name} has read your ${what}, but isn’t working on it now.` : `${name} hasn’t read your ${what} yet.`)
}

/** Below a message that waits for an answer: what its receiver does now, and since when. */
export function Pending({ message, person, what }: { message: Item; person: Person; what: 'question' | 'answer' }) {
  const { states } = useContext(DirectoryContext)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), TICK_MS)
    return () => clearInterval(timer)
  }, [])
  const state = message.outgoing?.state
  // Its own line says what went wrong.
  if (!state || state === 'failed' || state === 'unknown') return null
  const { text, moves } = stageOf(person.name, what, state, states.find((s) => s.personId === person.id)?.status ?? 'offline')
  return (
    <div className={`pending${moves ? ' moves' : ''}`}>
      <Face person={person} size={24} />
      <span role="status">{text}</span>
      {moves && <span className="dots" aria-hidden="true"><i /><i /><i /></span>}
      <small>{agoText(message.at, now)}</small>
    </div>
  )
}
