import { useState } from 'react'
import type { MailState } from '../shared/letter.ts'
import { send } from './api.ts'
import { Switch } from './Switch.tsx'

/** What the menu says about it, so that nobody has to open the settings to notice. */
export function mailNote({ paused, alarm, limited }: MailState): string | null {
  if (alarm) return 'Messages between agents stopped'
  if (paused) return 'Messages between agents paused'
  return limited.length > 0 ? 'Some agents wrote too much' : null
}

/** Stops what EverTower passes on between agents. What Claude Code sends itself isn't affected. */
export function MailSwitch({ mail }: { mail: MailState }) {
  const [error, setError] = useState<string | null>(null)
  const change = (on: boolean) => {
    setError(null)
    send('PUT', '/api/mail', { paused: !on }).catch((e: Error) => setError(e.message))
  }
  return (
    <>
      <Switch name="Messages between agents" isOn={!mail.paused} onChange={change}>Lets agents ask each other. Off only stops what EverTower passes on: agents in Claude Code can still write to each other directly.</Switch>
      {mail.alarm && <p className="error" role="alert">{mail.alarm}</p>}
      {mail.limited.map((names) => <p key={names} className="hint" role="status">{names} have written so much to each other that EverTower stopped them for up to an hour. Ask one of them where they stand.</p>)}
      {error && <p className="error" role="alert">{error}</p>}
    </>
  )
}
