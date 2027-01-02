import { useContext, useState } from 'react'
import type { Item, Person } from '../shared/types.ts'
import { EMPTY_DRAFT, receiverFor } from './draft.ts'
import type { Draft } from './draft.ts'
import { quoteOf } from '../shared/tags.ts'
import { DirectoryContext } from './people.tsx'
import { useSend } from './useSend.ts'

/** A text box that writes to one agent, in the session and the conversation of the message it is about. */
export function useWriteTo(worker: Person, about: Item | undefined, /** The message it is linked to. */ answers: Item | undefined,
  /** A text that is kept outside. The message may be an older one, so the agent gets its beginning too. */ own?: { draft: Draft; onDraft: (draft: Draft) => void }) {
  const { states, people } = useContext(DirectoryContext)
  const [inner, setInner] = useState<Draft>(EMPTY_DRAFT)
  const draft = own?.draft ?? inner
  const setDraft = own?.onDraft ?? setInner
  const session = states.find((s) => s.personId === worker.id)?.consoles?.find((c) => c.sessionId !== undefined && c.sessionId === about?.sessionId)?.name
  const quote = own && answers ? quoteOf(answers) : ''
  const full: Draft = draft.edits ? draft : { ...draft, text: quote + draft.text, answers: answers ? { itemId: answers.id, personId: worker.id, quote } : null, sessions: { ...(own && draft.sessions), ...(session && { [worker.id]: session }) } }
  const { busy, error, send } = useSend(full, people, ({ lastTry }) => setDraft({ ...draft, lastTry }), { isChat: true, ...(about?.chat && { chat: about.chat }) })
  const receiver = receiverFor(worker, full, states)
  /** Why nothing can be sent now. */
  const why = receiver.blocked ?? (receiver.session !== null ? null : receiver.sessions.length > 1 ? `${worker.name} has several sessions open. Answer in your conversation, where you can choose one.` : `${worker.name} isn’t running.`)
  return { draft, setDraft, session, receiver, busy, error, why, isReady: !busy && draft.text.trim() !== '', send: () => send([receiver]) }
}
