import { useContext, useState } from 'react'
import type { Item } from '../shared/types.ts'
import { send } from './api.ts'
import { EMPTY_DRAFT, withEdit } from './draft.ts'
import type { Draft } from './draft.ts'
import { DirectoryContext, listNames } from './people.tsx'

interface Props { item: Item; feed: Item[]; draft: Draft; onDraft: (draft: Draft) => void; /** Number of members, in a chat. */ chatSize?: number }

/** Rewrites a sent message. Its agents are asked to wait meanwhile. */
export function EditMessage({ item, feed, draft, onDraft, chatSize }: Props) {
  const { everyone, states } = useContext(DirectoryContext)
  const [asks, setAsks] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const copies = item.copies ?? [item]
  // A message of a conversation is edited there.
  if (!item.outgoing || (chatSize === undefined && item.chat)) return null
  const url = `/api/messages/${encodeURIComponent(item.id)}/edit`
  const isHere = draft.edits?.id === item.id
  const run = async (work: () => Promise<void>) => {
    try {
      setError(null)
      await work()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  const open = () => onDraft(withEdit(draft, item, feed.find((i) => i.id === item.outgoing!.answers), chatSize))
  const start = () => run(async () => {
    setAsks(false)
    await send('PUT', url)
    open()
  })
  const keep = () => run(async () => {
    await send('DELETE', url)
    if (isHere) onDraft(draft.edits?.before ?? EMPTY_DRAFT)
  })
  const problem = error && <p className="error" role="alert">{error}</p>
  if (copies.some((c) => c.outgoing!.editing)) {
    return isHere ? null : (
      <>
        <button type="button" onClick={open}>Continue editing</button>
        <button type="button" onClick={() => void keep()}>Keep the old one</button>
        {problem}
      </>
    )
  }
  // One at a time: the text box holds only one.
  if (draft.edits || !copies.every((c) => c.outgoing!.canEdit)) return problem || null
  const isRunning = (id: string) => (states.find((s) => s.personId === id)?.sessions.length ?? 0) > 0
  const absent = everyone.filter((p) => !isRunning(p.id) && copies.some((c) => !['failed', 'waiting'].includes(c.outgoing!.state) && c.to?.type === 'person' && c.to.personId === p.id))
  if (!asks) return <><button type="button" onClick={() => (absent.length > 0 ? setAsks(true) : void start())}>Edit</button>{problem}</>
  return (
    <div className="remove" role="group" aria-label="Edit this message?">
      <p>{listNames(absent)} {absent.length > 1 ? 'aren’t' : 'isn’t'} running, so EverTower can’t ask them to wait. If EverTower can’t reach them when you send the new version, it tells you and sends nothing.</p>
      <button type="button" onClick={() => void start()}>Edit anyway</button>
      <button type="button" onClick={() => setAsks(false)}>Leave it</button>
    </div>
  )
}
