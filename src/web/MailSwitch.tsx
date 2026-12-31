import { useState } from 'react'
import type { MailState } from '../shared/letter.ts'
import { send } from './api.ts'

/** Stops what EverTower passes on between agents. What Claude Code sends itself isn't affected. */
export function MailSwitch({ mail }: { mail: MailState }) {
  const [error, setError] = useState<string | null>(null)
  const change = () => {
    setError(null)
    send('PUT', '/api/mail', { paused: !mail.paused }).catch((e: Error) => setError(e.message))
  }
  return (
    <>
      <button type="button" className="entry" aria-label="Pause messages between agents" aria-pressed={mail.paused} title="Only stops what EverTower passes on. Agents in Claude Code can still write to each other directly." onClick={change}>Messages between agents: {mail.paused ? 'paused' : 'on'}</button>
      {mail.alarm && <p className="error" role="alert">{mail.alarm}</p>}
      {mail.limited.map((names) => <p key={names} className="hint" role="status">{names} have written so much to each other that EverTower stopped them for up to an hour. Ask one of them where they stand.</p>)}
      {error && <p className="error" role="alert">{error}</p>}
    </>
  )
}
