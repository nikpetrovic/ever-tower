import { useContext } from 'react'
import type { AnswerPlace } from '../shared/asks.ts'
import { placeOf, toolOf } from '../shared/asks.ts'
import { resumeCommand } from '../shared/tools.ts'
import type { Item } from '../shared/types.ts'
import { CopyButton } from './Consoles.tsx'
import { DirectoryContext } from './people.tsx'

const WORDS: Record<AnswerPlace['place'], string> = { here: 'You can answer here', console: 'Answer in the console', both: 'Here, and in the console' }

function reason({ why, place, actions }: AnswerPlace): string {
  switch (why) {
    case 'approval': return `Only there can you approve: ${actions.join(', ')}.${place === 'both' ? ' The rest you can answer here.' : ''}`
    case 'elsewhere': return 'It asks you to answer in a session.'
    case 'prompt': return 'A question is open on the screen there.'
    case 'closed': return 'Its session is closed.'
    default: return ''
  }
}

const Command = ({ text }: { text: string }) => <><br /><code>{text}</code> <CopyButton text={text} /></>

/** Says whether an answer from EverTower is enough, and otherwise how to get to the right console. */
export function AnswerPlaceHint({ item }: { item: Item }) {
  const { everyone, states } = useContext(DirectoryContext)
  const { from, sessionId } = item
  const author = from.type === 'person' ? everyone.find((p) => p.id === from.personId) : undefined
  const tool = toolOf(item, author)
  const found = from.type === 'person' ? placeOf(item, states.find((s) => s.personId === from.personId), tool) : null
  if (!found) return null
  if (author?.former) return <div className="answer-place console"><p>{author.name} {author.former.replaced ? 'has left the team' : 'can’t come back'}. {author.former.name} does this work now, but hasn’t read this message.</p></div>
  const { place, why, console, wakes } = found
  const name = author?.name
  const canResume = (why === 'closed' || (wakes && place !== 'here')) && sessionId !== undefined && /^[0-9a-f-]+$/.test(sessionId)
  return (
    <div className={`answer-place ${place}`}>
      <b>{WORDS[place]}</b>
      {wakes && place !== 'console' && <p>{name} is offline. Your answer wakes them up.</p>}
      {place !== 'here' && (
        <p>
          {reason(found)}
          {canResume && <Command text={resumeCommand(tool ?? 'claude', sessionId)} />}
          {console && why !== 'elsewhere' && (console.attachId ? <Command text={`claude attach ${console.attachId}`} /> : ` It’s in the terminal window “${console.name}”.`)}
        </p>
      )}
    </div>
  )
}
