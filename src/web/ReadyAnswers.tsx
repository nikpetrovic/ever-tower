import { useContext, useRef, useState } from 'react'
import type { MouseEvent, RefObject } from 'react'
import { readyAnswers } from '../shared/answers.ts'
import { placeOf, toolOf } from '../shared/asks.ts'
import { findSecrets } from '../shared/mask.ts'
import type { Item } from '../shared/types.ts'
import { sendMessage } from './api.ts'
import { addressOf, EMPTY_DRAFT, hasContent, receiversOf, withAnswer } from './draft.ts'
import type { Draft } from './draft.ts'
import type { Shown } from './MessageBody.tsx'
import { DirectoryContext } from './people.tsx'

/** The next question moves up after an answer. A click this soon was meant for the one before. */
const PAUSE_MS = 600

interface Props {
  item: Item
  /** Nothing can be answered with one click before the user has seen the whole message. */
  shown: Shown
  /** The open session that asks, when it is known. */
  session: string | undefined
  isAnswered: boolean
  draft: Draft
  onDraft: (draft: Draft) => void
  /** When the last ready-made answer was sent, for the whole panel. */
  lastClick: RefObject<number>
}

/** Buttons that send an answer at once. What the user is writing stays as it is. */
export function ReadyAnswers({ item, shown, session, isAnswered, draft, onDraft, lastClick }: Props) {
  const { people, states } = useContext(DirectoryContext)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** The same answer keeps its id, so trying again can't send it twice. */
  const ids = useRef(new Map<string, string>())
  const { from } = item
  if (from.type !== 'person' || isAnswered) return null
  const answers = readyAnswers(item, placeOf(item, states.find((s) => s.personId === from.personId), toolOf(item, people.find((p) => p.id === from.personId))))
  if (answers.length === 0) return null
  if (!shown.isWhole) return <p className="role">Choose “Show more” to answer with one click.</p>
  if (!shown.isRead) return <p className="role">Read the whole message to answer with one click.</p>

  const answer = async (text: string) => {
    const own = withAnswer({ ...EMPTY_DRAFT, text }, item, session)
    const to = receiversOf(own, people, states).flatMap((r) => (r.session ? [addressOf(r)] : []))
    if (to.length !== 1 || findSecrets(own.text).length > 0) {
      // Something is left to decide, so it goes to the text box first.
      onDraft(withAnswer(hasContent(draft) ? draft : { ...draft, text }, item, session))
      return
    }
    const id = ids.current.get(text) ?? crypto.randomUUID()
    ids.current.set(text, id)
    setBusy(true)
    setError(null)
    try {
      await sendMessage({ id, to, text: own.text, urgent: false, answers: item.id, audience: null, ...(item.chat && { chat: item.chat }) })
      if (draft.answers?.itemId === item.id && !hasContent(draft)) onDraft(EMPTY_DRAFT)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const onClick = (e: MouseEvent, text: string) => {
    if (e.detail > 1 || Date.now() - lastClick.current < PAUSE_MS) return
    lastClick.current = Date.now()
    void answer(text)
  }
  return (
    <div className="ready-answers" role="group" aria-label="Answer with one click">
      {answers.map((a, i) => <button key={a} type="button" className={i === 0 ? 'yes' : undefined} disabled={busy} onClick={(e) => onClick(e, a)}>{a}</button>)}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  )
}
