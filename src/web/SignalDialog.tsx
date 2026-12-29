import { useState } from 'react'
import { formatTime } from '../shared/profile.ts'
import type { SignalState } from '../shared/types.ts'
import { send } from './api.ts'
import { Modal } from './Modal.tsx'
import { SIGNAL_TEXT } from './signal.tsx'

interface Props { signal: SignalState; onClose: () => void }

/** Connects the user's phone, or disconnects it. */
export function SignalDialog({ signal, onClose }: Props) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = async (method: 'POST' | 'DELETE', body?: object) => {
    setBusy(true)
    setError(null)
    try {
      await send(method, '/api/signal', body)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const { status, account, accounts, code, until, problem } = signal
  const isBusy = busy || status === 'starting'
  return (
    <Modal label="Signal" className="dialog" onClose={onClose}>
      <h1>Signal</h1>
      {status === 'pairing' && code ? (
        <>
          <p>Do this on your phone, until {formatTime(until!)}:</p>
          <ol className="steps">
            <li>Open Signal and start a new chat with this number: <b className="number">{account}</b></li>
            <li>Send this code, and nothing else: <b className="code" aria-label="Code">{code}</b></li>
            <li>Wait for the answer “EverTower: connected”. This window then says the same.</li>
          </ol>
          <p className="hint">EverTower only listens to the phone that sends the code. Don’t show it to anyone.</p>
        </>
      ) : (
        <p role="status">{SIGNAL_TEXT[status]}{status === 'on' && `, through the number ${account}`}.{problem && ` ${problem}`}</p>
      )}
      {status === 'on' && <p>Choose Signal in “New conversation”, alone or together with agents. Only what is said in that conversation goes to your phone.</p>}
      {(status === 'off' || status === 'changed') && !accounts && (
        <ul className="steps">
          <li>Messages of the one conversation you choose Signal for go through Signal to your phone, end-to-end encrypted. Everything else stays on this computer.</li>
          <li>What you write on the phone counts as written by you. Agents in pi and GitHub Copilot may take it as your approval.</li>
          <li>You need Signal CLI with a number of its own. The installation guide says how.</li>
        </ul>
      )}
      {accounts && <p>Signal CLI has several numbers. Which one is for EverTower?</p>}
      {accounts?.map((a) => <button key={a} type="button" className="button" disabled={isBusy} onClick={() => void run('POST', { account: a })}>{a}</button>)}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        {status !== 'off' && <button type="button" className="danger" disabled={busy} onClick={() => void run('DELETE')}>{status === 'pairing' || status === 'starting' ? 'Cancel' : 'Disconnect'}</button>}
        <button type="button" onClick={onClose}>Close</button>
        {(status === 'off' || status === 'changed') && !accounts && <button type="button" className="primary" disabled={isBusy} onClick={() => void run('POST', {})}>{busy ? 'Starting…' : 'Connect Signal'}</button>}
      </div>
    </Modal>
  )
}
