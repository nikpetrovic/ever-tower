import { useContext, useLayoutEffect, useRef, useState } from 'react'
import type { MouseEvent } from 'react'
import { findSecrets } from '../shared/mask.ts'
import { formatTime } from '../shared/profile.ts'
import { findTag, matchPeople, taggedPeople } from '../shared/tags.ts'
import type { Item, Person } from '../shared/types.ts'
import { afterEdit, audienceOf, chatReceivers, EMPTY_DRAFT, hasContent, isStarted, receiversOf, strangerIn, withoutAnswer, withSuggestion, withText } from './draft.ts'
import type { Draft, DraftReceiver } from './draft.ts'
import { AnswerPlaceHint } from './AnswerPlace.tsx'
import { DirectoryContext, listNames } from './people.tsx'
import { send as request } from './api.ts'
import { ReadingContext } from './reading.ts'
import { SessionChoice } from './SessionChoice.tsx'
import { TagBox } from './TagBox.tsx'
import { questionFor } from '../shared/suggest.ts'
import { UrgentDialog } from './UrgentDialog.tsx'
import { useSend } from './useSend.ts'
import { useSuggestion } from './useSuggestion.ts'

const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' })

/** Words that suggest that the user means more agents than the tagged ones. */
const CALLS_EVERYONE = /\b(?:everyone|everybody|all of you|you all)\b/i

interface Props { draft: Draft; onDraft: (draft: Draft) => void }
/** The conversation that is written to. Without one, tags decide who gets the message. */
interface Chat { id: string; members: Person[] }

const EVERYONE_HINT = 'Write to everyone, or type @ to choose who gets it. Shift+Enter starts a new line.'

function Receiver({ receiver, draft, onDraft }: Props & { receiver: DraftReceiver }) {
  const { person, sessions, asleep, blocked } = receiver
  return (
    <li>
      <span>{person.name}</span>
      {draft.answers?.personId === person.id && <button type="button" aria-label={`Don’t answer ${person.name}`} onClick={() => onDraft(withoutAnswer(draft))}>×</button>}
      {!blocked && <SessionChoice receiver={receiver} draft={draft} onDraft={onDraft} />}
      {blocked && <p className="error">The role of {person.name} isn’t active, so nothing is sent. {blocked} The profile says what to do.</p>}
      {asleep && <p className="asleep">{person.name} is offline. Sending wakes them up: “{asleep.name}”, last used {day.format(new Date(asleep.lastUsed))}, {formatTime(asleep.lastUsed)}.</p>}
      {sessions.length === 0 && !asleep && !blocked && <p className="error">{person.name} is not running.</p>}
    </li>
  )
}

/** Says that a message goes to everyone, and what that means. */
function Everyone({ audience, receivers, people }: { audience: 'all' | 'affected'; receivers: DraftReceiver[]; people: Person[] }) {
  const { states } = useContext(DirectoryContext)
  const isBlocked = (p: Person) => states.some((s) => s.personId === p.id && s.roleProblem)
  const missing = people.filter((p) => !receivers.some((r) => r.person.id === p.id))
  const absent = missing.filter((p) => !isBlocked(p))
  const blocked = missing.filter(isBlocked)
  if (receivers.length === 0) return <p className="error" role="status">No agent is running.</p>
  return (
    <div className="everyone" role="status">
      <p>{`To everyone running (${receivers.length}). ${audience === 'all' ? 'Everyone has to reply.' : 'Only agents affected by it reply.'}`}</p>
      {absent.length > 0 && <p className="role">Not running: {absent.map((p) => p.name).join(', ')}</p>}
      {blocked.length > 0 && <p className="error">Role not active, so nothing is sent to: {blocked.map((p) => p.name).join(', ')}</p>}
    </div>
  )
}

/** Who of a chat doesn't get the message. */
function ChatHints({ draft, onDraft, chat, getsLater, unreachable, blocked, outsiders }: Props & { chat: Chat; /** Someone else gets it now, and it isn't urgent. */ getsLater: boolean; unreachable: Person[]; blocked: Person[]; outsiders: Person[] }) {
  return (
    <>
      {draft.only && <p className="role" role="status">Only to {listNames(chat.members.filter((p) => draft.only!.includes(p.id)))}. <button type="button" className="quiet" onClick={() => onDraft({ ...draft, only: undefined, onlyAsker: undefined })}>Send to everyone here</button></p>}
      {unreachable.length > 0 && <p className={getsLater ? 'role' : 'error'} role="status">{listNames(unreachable)} {unreachable.length > 1 ? 'are' : 'is'} not running and {getsLater ? `${unreachable.length > 1 ? 'get' : 'gets'} this later` : 'won’t get this'}.</p>}
      {blocked.length > 0 && <p className={getsLater ? 'role' : 'error'} role="status">Role not active, so {getsLater ? <>{listNames(blocked)} {blocked.length > 1 ? 'get' : 'gets'} this later</> : <>nothing is sent to {listNames(blocked)}</>}.</p>}
      {outsiders.length > 0 && <p className="error" role="status">{listNames(outsiders)} {outsiders.length > 1 ? 'aren’t' : 'isn’t'} in this conversation and won’t get this.</p>}
    </>
  )
}

/**
 * Who would get the suggested reply. Its words are in grey in the text box, unless a quoted question is there.
 * One line in all cases: if it came and went with the message on the screen, the list would change its height, and move the message out of sight and back.
 */
function Suggested({ name, state, quoted, onUse, onHide }: { name: string; state: 'unread' | 'loading' | 'ready'; quoted: string | null; onUse: () => void; onHide: () => void }) {
  return (
    <div className={quoted ? 'suggested quoted' : 'suggested'} role="group" aria-label={state === 'ready' ? 'Suggested reply' : 'No suggested reply yet'}>
      {state === 'unread' && <p title={`Open the whole message of ${name} and read it to its end`}>Read all of <b>@{name}</b> for a suggestion</p>}
      {state === 'loading' && <p>Suggesting for <b>@{name}</b>…</p>}
      {state === 'ready' && <><p>Suggested for <b>@{name}</b>{quoted && <>: <span>{quoted}</span></>}</p>
        <button type="button" className="quiet" title="Tab" aria-label="Use" onClick={onUse}>Use (Tab)</button></>}
      <button type="button" className="quiet" title="Escape" aria-label="Hide the suggested reply" onClick={onHide}>×</button>
    </div>
  )
}

/** Where the user writes to the agents. Nothing is sent before Enter or the button is pressed. */
export function Composer({ draft, onDraft, feed, chat }: Props & { feed: Item[]; chat?: Chat }) {
  const { people, states, suggests } = useContext(DirectoryContext)
  const reading = useContext(ReadingContext)
  const box = useRef<HTMLTextAreaElement>(null)
  const answered = useRef(draft.answers)
  const edited = useRef(draft.edits?.id)
  const [keepError, setKeepError] = useState<string | null>(null)
  const question = draft.answers && feed.find((i) => i.id === draft.answers?.itemId)
  // An answer from the panel belongs to the conversation where the question was asked.
  const { busy, error, send, clearError } = useSend(draft, people, onDraft, { chat: chat?.id ?? question?.chat, isChat: chat !== undefined })
  const inView = chat ? feed.filter((i) => i.chat === chat.id) : feed
  const find = (among?: ReadonlySet<string>) => (suggests && !draft.edits ? questionFor(inView, draft.answers?.itemId, { people, states, among }) : undefined)
  // The question that is being answered was chosen by the user, so it may be out of sight.
  const seen = find(draft.answers ? reading.read : reading.onScreen)
  const asking = seen ?? find()
  const suggestion = useSuggestion(seen)
  const [hidden, setHidden] = useState<string | null>(null)
  const isHelpful = asking && suggestion !== null && asking.id !== hidden && !hasContent(draft) && !draft.urgent && !draft.only && !busy
  const askerId = isHelpful && asking.from.type === 'person' ? asking.from.personId : null
  const asker = people.find((p) => p.id === askerId)
  const ready = asker && seen && suggestion ? suggestion : null
  const latest = useRef(draft)
  latest.current = draft
  const [warnsOfSecret, setWarnsOfSecret] = useState(false)
  const [confirming, setConfirming] = useState(false)

  useLayoutEffect(() => {
    if (draft.answers && draft.answers !== answered.current) {
      box.current?.focus()
      box.current?.setSelectionRange(draft.text.length, draft.text.length)
    }
    answered.current = draft.answers
  }, [draft.answers])

  useLayoutEffect(() => {
    if (draft.edits && draft.edits.id !== edited.current) {
      box.current?.focus()
      box.current?.setSelectionRange(draft.text.length, draft.text.length)
    }
    edited.current = draft.edits?.id
  }, [draft.edits])

  const chosen = chat ? chatReceivers(draft, chat.members, states) : receiversOf(draft, people, states)
  const isUnreachable = (r: DraftReceiver) => chat !== undefined && r.session === null && r.closed === null
  const receivers = chosen.filter((r) => !isUnreachable(r))
  const audience = chat ? null : audienceOf(draft, people)
  // Not while a name is still being typed.
  const typed = findTag(draft.text, draft.text.length)
  const stranger = chat || (typed && matchPeople(people, typed.query).length > 0) ? null : strangerIn(draft, people)
  // For everyone, only those with something to choose or to know are listed.
  const listed = audience || chat ? receivers.filter((r) => r.sessions.length > 1 || r.closed || r.asleep) : receivers
  // Who gets an urgent message is decided in its own dialog.
  const isReady = hasContent(draft) && !busy && (draft.urgent || (receivers.length > 0 && receivers.every((r) => r.session !== null)))
  const change = (next: Draft) => {
    setWarnsOfSecret(false)
    onDraft(next)
  }
  const unreached = chosen.filter(isUnreachable).map((r) => r.person)
  const sendTo = async (chosen: DraftReceiver[]) => {
    if (!await send(chosen, unreached)) return
    setConfirming(false)
    // What was typed in the meantime is kept.
    const isSame = latest.current.text === draft.text
    if (draft.edits) change(afterEdit(draft.edits.before, isSame ? null : latest.current.text))
    else if (isSame) change(EMPTY_DRAFT)
  }
  const submit = () => {
    if (draft.urgent) {
      clearError()
      setConfirming(true)
    } else if (findSecrets(draft.text).length > 0 && !warnsOfSecret) setWarnsOfSecret(true)
    else void sendTo(receivers)
  }
  const onClick = (e: MouseEvent) => {
    // The second click of a double click must not answer a question that has only just appeared.
    if (e.detail <= 1) submit()
  }
  const cancel = async () => {
    clearError()
    setKeepError(null)
    try {
      if (draft.edits) await request('DELETE', `/api/messages/${encodeURIComponent(draft.edits.id)}/edit`)
    } catch (e) {
      setKeepError(e instanceof Error ? e.message : String(e))
      return
    }
    change(draft.edits?.before ?? EMPTY_DRAFT)
    box.current?.focus()
  }
  const useSuggested = () => {
    if (!seen || !asker || ready === null) return
    const session = states.flatMap((s) => s.consoles ?? []).find((c) => c.sessionId === seen.sessionId)?.name
    change(withSuggestion(draft, seen, ready, { session, tag: chat ? null : asker.name, only: chat && chat.members.length > 1 ? asker.id : null }))
    box.current?.focus()
  }
  const hideSuggested = () => {
    setHidden(asking?.id ?? null)
    box.current?.focus()
  }
  const onEnter = () => {
    // Only the button answers the question about a password, so that pressing Enter twice doesn't.
    if (isReady && !warnsOfSecret) submit()
  }
  const label = draft.urgent ? 'Send…' : busy ? 'Sending…' : warnsOfSecret ? 'Send anyway' : 'Send'
  return (
    <form className="composer" aria-label="Write to the agents" onSubmit={(e) => e.preventDefault()}>
      {draft.edits && <p className="role" role="status">You are editing a message you sent. What you send now replaces it.</p>}
      {audience && <Everyone audience={audience} receivers={receivers} people={people} />}
      {listed.length > 0 && <ul className="receivers" aria-label="Receivers">{listed.map((r) => <Receiver key={r.person.id} receiver={r} draft={draft} onDraft={change} />)}</ul>}
      {chat && <ChatHints draft={draft} onDraft={change} chat={chat} getsLater={receivers.length > 0 && !draft.urgent} unreachable={chosen.filter((r) => isUnreachable(r) && !r.blocked).map((r) => r.person)} blocked={chosen.filter((r) => r.blocked).map((r) => r.person)} outsiders={taggedPeople(draft.text, people).filter((p) => !chat.members.some((m) => m.id === p.id))} />}
      {question && <AnswerPlaceHint item={question} />}
      {asker && <Suggested name={asker.name} state={ready !== null ? 'ready' : seen ? 'loading' : 'unread'} quoted={draft.text === '' ? null : ready} onUse={useSuggested} onHide={hideSuggested} />}
      <TagBox box={box} text={draft.text} people={chat?.members ?? people} suggestion={ready !== null ? { use: useSuggested, hide: hideSuggested } : undefined} placeholder={ready !== null ? ready : chat ? `Write to ${listNames(chat.members)}. Shift+Enter starts a new line.` : EVERYONE_HINT} offersAll={!chat} onChange={(text) => change(withText(draft, text))} onEnter={onEnter} />
      {!chat && !audience && !draft.urgent && !draft.answers && receivers.length > 0 && CALLS_EVERYONE.test(draft.text) && <p className="role" role="status">Only {receivers.map((r) => r.person.name).join(', ')} {receivers.length > 1 ? 'get' : 'gets'} this. Type @all to reach everyone.</p>}
      {stranger && !draft.urgent && <p className="error" role="status">“{stranger}” is nobody here. Choose a name, or type @all.</p>}
      {warnsOfSecret && <p className="error">This looks like it contains a password or key. The agent will see it.</p>}
      {keepError && <p className="error" role="alert">{keepError}</p>}
      {error && !confirming && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        {!chat && <label><input type="checkbox" checked={draft.urgent} onChange={(e) => change({ ...draft, urgent: e.target.checked })} /> Urgent</label>}
        {isStarted(draft) && !busy && <button type="button" onClick={() => void cancel()}>{draft.edits ? 'Keep the old one' : 'Cancel'}</button>}
        <button type="button" className="primary" disabled={!isReady} onClick={onClick}>{label}</button>
      </div>
      {confirming && <UrgentDialog draft={draft} feed={feed} busy={busy} error={error} onDraft={change} onClose={() => setConfirming(false)} onSend={(chosen) => void sendTo(chosen)} />}
    </form>
  )
}
