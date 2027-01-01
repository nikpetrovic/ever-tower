import { useContext, useState } from 'react'
import { doneText, neededIn } from '../shared/needed.ts'
import type { Item } from '../shared/types.ts'
import { EMPTY_DRAFT, receiverFor } from './draft.ts'
import type { Draft } from './draft.ts'
import { DirectoryContext } from './people.tsx'
import { useSend } from './useSend.ts'

/** Tells the agent that what was missing is there now, so that it checks that and goes on. */
export function NeededDone({ item }: { item: Item }) {
  const { people, states } = useContext(DirectoryContext)
  const needed = neededIn(item.text)
  const { from } = item
  const author = from.type === 'person' ? people.find((p) => p.id === from.personId) : undefined
  const session = states.find((s) => s.personId === author?.id)?.consoles?.find((c) => c.sessionId === item.sessionId)?.name
  const [lastTry, setLastTry] = useState<Draft['lastTry']>(null)
  const [sent, setSent] = useState(false)
  const draft: Draft = { ...EMPTY_DRAFT, lastTry, text: doneText(needed), answers: { itemId: item.id, personId: author?.id ?? '', quote: '' }, sessions: author && session ? { [author.id]: session } : {} }
  const { busy, error, send } = useSend(draft, people, (d) => setLastTry(d.lastTry), { isChat: true, ...(item.chat && { chat: item.chat }) })
  if (!author || needed.length === 0 || item.forYou !== 'open') return null
  if (sent) return <p className="needed-sent" role="status">Sent. {author.name} checks it and goes on.</p>
  const receiver = receiverFor(author, draft, states)
  if (receiver.blocked) return <p className="hint">{receiver.blocked}</p>
  if (receiver.session === null) return <p className="hint">{receiver.sessions.length > 1 ? `${author.name} has several sessions open. Tell the right one in your conversation when it is done.` : `${author.name} isn’t running. Start them again, then you can say here that it is done.`}</p>
  return (
    <div className="needed-done">
      <button type="button" className="primary" disabled={busy} onClick={() => void send([receiver]).then((ok) => { if (ok) setSent(true) })}>{busy ? 'Sending…' : 'It’s done, go on'}</button>
      <small>{author.name} checks it first, and tells you if something is still missing.</small>
      <details><summary>What is sent</summary><p>{draft.text}</p></details>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  )
}
