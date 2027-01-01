import { asksApproval, toolOf } from '../shared/asks.ts'
import type { Item, Person } from '../shared/types.ts'
import type { Draft } from './draft.ts'
import { EditMessage } from './EditMessage.tsx'
import { MessageText } from './MessageText.tsx'
import { OutgoingState } from './OutgoingState.tsx'
import { Pending } from './Pending.tsx'
import { RemoveMessage } from './RemoveMessage.tsx'

const when = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

export const WrittenAt = ({ at }: { at: string }) => <time dateTime={at}>{when.format(new Date(at))}</time>

interface Props { answer: Item; /** What it is about. */ asked: Item; author: Person; /** The name of the session that asked. */ session: string | undefined; items: Item[]; draft: Draft; onDraft: (draft: Draft) => void }

/** What the user has answered, in the place of the text box. */
export function SentAnswer({ answer, asked, author, session, items, draft, onDraft }: Props) {
  const needsConsole = asked.forYou === 'open' && !toolOf(asked, author) && asksApproval(asked)
  return (
    <div className="sent-answer" role="group" aria-label="Your answer">
      <small><b>You {asked.forYou === null ? 'wrote' : 'answered'}</b> on <WrittenAt at={answer.at} /></small>
      <MessageText text={answer.text} />
      <OutgoingState item={answer} outgoing={answer.outgoing!} />
      <Pending message={answer} person={author} what="answer" />
      <div className="body-actions">
        <EditMessage item={answer} feed={items} draft={draft} onDraft={onDraft} chatSize={1} />
        <RemoveMessage item={answer} label="Take back" />
      </div>
      {needsConsole && <small>It doesn’t count as your approval in Claude Code. If {author.name} still needs that, give it in the console{session && <>, in the session “{session}”</>}.</small>}
    </div>
  )
}
