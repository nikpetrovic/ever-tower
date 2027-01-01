import { useCallback, useContext, useEffect, useState } from 'react'
import { doingOf, recommended } from '../shared/duplicates.ts'
import type { OpenSession } from '../shared/duplicates.ts'
import { TOOL_NAMES } from '../shared/tools.ts'
import type { Person } from '../shared/types.ts'
import { agoText } from '../shared/waiting.ts'
import { loadSessions, send } from './api.ts'
import { CopyButton } from './Consoles.tsx'
import { MessageText } from './MessageText.tsx'
import { Modal } from './Modal.tsx'
import { DirectoryContext } from './people.tsx'
import { useStored } from './useStored.ts'

const list = new Intl.ListFormat('en')
const namesOf = (sessions: OpenSession[]) => list.format(sessions.map((s) => `“${s.name}”`))
const SAID_MAX = 160
const inShort = (text: string) => {
  const line = text.split('\n').find((l) => l.trim() !== '') ?? ''
  return line.length > SAID_MAX ? `${line.slice(0, SAID_MAX)}…` : line
}

const REMEMBERED = 3
type Remembered = Pick<OpenSession, 'sessionId' | 'name' | 'command'>

/** The sessions of someone that the user closed here last, so that they can be opened again later too. */
function useClosed(personId: string): [Remembered[], (sessions: Remembered[]) => void] {
  const [stored, store] = useStored(`closedSessions ${personId}`, '[]')
  let known: Remembered[] = []
  try {
    const value: unknown = JSON.parse(stored)
    if (Array.isArray(value)) known = value.filter((s) => typeof s?.sessionId === 'string' && typeof s?.name === 'string' && (s.command === null || typeof s.command === 'string'))
  } catch {
    // Someone else has written there. Then nothing is remembered.
  }
  return [known, (sessions) => store(JSON.stringify([...sessions.map(({ sessionId, name, command }) => ({ sessionId, name, command })), ...known].slice(0, REMEMBERED)))]
}

/** In the profile. Leaves out those that are open again. */
export function ClosedSessions({ person }: { person: Person }) {
  const { states } = useContext(DirectoryContext)
  const [known] = useClosed(person.id)
  const open = states.find((s) => s.personId === person.id)?.consoles?.map((c) => c.sessionId) ?? []
  const closed = known.filter((s) => !open.includes(s.sessionId))
  return closed.length > 0 && <><h2>Closed by you</h2>{closed.map((s) => <Closed key={s.sessionId} session={s} />)}</>
}

/** Shown only for someone with several open sessions. */
export function ManySessions({ person }: { person: Person }) {
  const { states, showSessions } = useContext(DirectoryContext)
  const count = states.find((s) => s.personId === person.id)?.sessions.length ?? 0
  if (count < 2 || !showSessions) return null
  return <button type="button" className="status many-sessions" title="Choose which one stays" onClick={() => showSessions(person.id)}>{count} open sessions</button>
}

function Session({ session, others, isBest, onKeep }: { session: OpenSession; others: OpenSession[]; isBest: boolean; onKeep: () => void }) {
  const stuck = others.find((s) => s.blocked)
  const { name, tool, lastActive, said } = session
  return (
    <li aria-label={name} className={isBest ? 'best' : undefined}>
      <div>
        <b>{name}</b>{isBest && <small className="pill done">Recommended</small>}
        <p>{doingOf(session)}{tool !== 'claude' && `, in ${TOOL_NAMES[tool]}`}</p>
        {said && <div className="session-said"><small>Said last:</small> <MessageText text={inShort(said)} /></div>}
        <small>{lastActive ? `Last active ${agoText(lastActive, Date.now())}` : 'Not used yet'}</small>
        {stuck && <small className="hint">“{stuck.name}” can’t be closed now. {stuck.blocked}</small>}
      </div>
      <button type="button" className={isBest ? 'primary' : 'button'} disabled={stuck !== undefined} onClick={onKeep}>Keep this one</button>
    </li>
  )
}

function Closed({ session }: { session: Remembered }) {
  const [shows, setShows] = useState(false)
  return (
    <div className="closed-session">
      <p>“{session.name}” is closed. Its conversation is saved.</p>
      {session.command && !shows && <button type="button" className="quiet" onClick={() => setShows(true)}>Open again</button>}
      {session.command && shows && <p>Run this in a terminal:<br /><code>{session.command}</code> <CopyButton text={session.command} /></p>}
    </div>
  )
}

/** Shows what the open sessions of someone do. The user chooses which one stays, and confirms. */
export function DuplicatesDialog({ person, onClose }: { person: Person; onClose: () => void }) {
  const { states, chooseSession } = useContext(DirectoryContext)
  const [sessions, setSessions] = useState<OpenSession[] | null>(null)
  const [keepId, setKeepId] = useState<string | null>(null)
  const [closed, setClosed] = useState<OpenSession[]>([])
  const [, remember] = useClosed(person.id)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const look = useCallback(() => loadSessions(person.id).then(setSessions, (e: unknown) => setError(e instanceof Error ? e.message : String(e))), [person.id])
  const now = states.find((s) => s.personId === person.id)
  // Looks again whenever one starts, stops, or is closed.
  const change = JSON.stringify(now?.consoles?.map((c) => [c.sessionId, c.status]) ?? now?.sessions)
  useEffect(() => { void look() }, [look, change])

  const kept = sessions?.find((s) => s.sessionId === keepId)
  const others = sessions?.filter((s) => s.sessionId !== keepId) ?? []
  const stuck = others.find((s) => s.blocked)
  const best = recommended(sessions ?? [])
  const confirm = async () => {
    setBusy(true)
    setError(null)
    try {
      await send('POST', `/api/people/${encodeURIComponent(person.id)}/sessions/close`, { keep: keepId, close: others.map((s) => s.sessionId) })
      setClosed(others)
      remember(others)
      chooseSession?.(person.id, kept!.name)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      await look()
    }
    setKeepId(null)
    setBusy(false)
  }
  const asking = others.filter((s) => s.asks)
  return (
    <Modal label={`Open sessions of ${person.name}`} className="dialog duplicates" onClose={onClose}>
      {closed.length > 0 ? (
        <>
          <h1>Done</h1>
          {closed.map((s) => <Closed key={s.sessionId} session={s} />)}
        </>
      ) : kept && others.length > 0 ? (
        <>
          <h1>Close the other {others.length === 1 ? 'session' : `${others.length} sessions`}?</h1>
          <p>{namesOf(others)} will be closed. “{kept.name}” stays open.</p>
          {asking.length > 0 && <p className="hint">{namesOf(asking)} {asking.length === 1 ? 'waits' : 'wait'} for your answer. After closing, you can’t answer there any more.</p>}
          <p className="role">The conversation stays saved, and you can open it again. What is typed in its terminal but not sent is lost.</p>
          {stuck && <p className="error">“{stuck.name}” can’t be closed now. {stuck.blocked}</p>}
        </>
      ) : sessions && sessions.length < 2 ? <><h1>{person.name}</h1><p>Only one session is open now. There is nothing to choose.</p></> : (
        <>
          <h1>{person.name} has {sessions?.length ?? now?.sessions.length} open sessions</h1>
          <p className="role">Which one should stay? You confirm before anything is closed.</p>
          {!sessions && !error && <p className="role" role="status">Looking at them…</p>}
          <ul className="session-list">
            {sessions?.map((s) => <Session key={s.sessionId} session={s} others={sessions.filter((o) => o !== s)} isBest={s.sessionId === best} onKeep={() => { setError(null); setKeepId(s.sessionId) }} />)}
          </ul>
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        {kept && closed.length === 0
          ? <><button type="button" className="quiet" disabled={busy} onClick={() => setKeepId(null)}>Back</button><button type="button" className="send" disabled={busy || stuck !== undefined} onClick={() => void confirm()}>{busy ? 'Closing…' : `Close ${namesOf(others)}`}</button></>
          : <button type="button" className="quiet" onClick={onClose}>{closed.length > 0 ? 'Close this window' : 'Not now'}</button>}
      </div>
    </Modal>
  )
}
