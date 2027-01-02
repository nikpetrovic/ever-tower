import { useState } from 'react'
import type { Person, PersonState } from '../shared/types.ts'
import { send } from './api.ts'

/** Starts someone in Claude Code again, or restarts them, without a terminal. Shows nothing where that isn't possible. */
export function StartAgent({ person, state, onSaved }: { person: Person; state: PersonState; onSaved: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const [asks, setAsks] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [session, ...others] = state.consoles ?? []
  const canStart = state.asleep !== undefined && state.sessions.length === 0
  const canRestart = session?.sessionId !== undefined && !session.tool && others.length === 0
  if (person.former || state.roleProblem || (!canStart && !canRestart)) return null
  const act = async (what: 'start' | 'restart') => {
    setBusy(true)
    setError(null)
    try {
      await send('POST', `/api/people/${encodeURIComponent(person.id)}/${what}`)
      await onSaved()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
      setAsks(false)
    }
  }
  return (
    <div className="start-agent">
      {canStart && <>
        <button type="button" className="button" disabled={busy} onClick={() => void act('start')}>{busy ? 'Starting…' : `Start ${person.name}`}</button>
        <p className="hint">Continues in the background and remembers everything. Write in the chat as usual.</p>
      </>}
      {canRestart && !asks && <>
        <button type="button" className="button" disabled={session.status !== 'idle'} onClick={() => { setError(null); setAsks(true) }}>Restart</button>
        {session.status !== 'idle' && <p className="hint">Possible as soon as {person.name} is idle.</p>}
      </>}
      {canRestart && asks && <>
        <p>{person.name} closes and comes back in the background, with the whole history.{!session.attachId && ' Its terminal window is no longer used.'}</p>
        <div className="actions">
          <button type="button" disabled={busy} onClick={() => setAsks(false)}>Cancel</button>
          <button type="button" className="primary" disabled={busy} onClick={() => void act('restart')}>{busy ? 'Restarting…' : 'Yes, restart'}</button>
        </div>
      </>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  )
}
