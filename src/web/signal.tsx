import { useContext, useState } from 'react'
import type { SignalState } from '../shared/types.ts'
import { send } from './api.ts'
import { DirectoryContext } from './people.tsx'

/** Whether Signal can be chosen for a conversation. */
export const canJoin = (signal: SignalState | undefined): boolean => signal?.status === 'on' || signal?.status === 'down'

export const SIGNAL_TEXT: Record<SignalState['status'], string> = {
  off: 'Not connected', starting: 'Starting…', pairing: 'Waiting for the code', on: 'Connected', down: 'Not working at the moment', changed: 'Has to be connected again',
}

export const MISSING_TEXT: Record<NonNullable<SignalState['missing']>, string> = { program: 'Not installed', number: 'No number yet' }

/** What is missing on the phone, with a way to send it again. */
export function Undelivered() {
  const { signal } = useContext(DirectoryContext)
  const [error, setError] = useState<string | null>(null)
  if (!signal || signal.undelivered === 0) return null
  const again = () => send('POST', '/api/signal/again').then(() => setError(null), (e: unknown) => setError(e instanceof Error ? e.message : String(e)))
  return (
    <>
      <p className="error" role="status">{signal.undelivered === 1 ? 'One message' : `${signal.undelivered} messages`} may not have reached your phone. {signal.status === 'on' && <button type="button" onClick={() => void again()}>Send again</button>}</p>
      {error && <p className="error" role="alert">{error}</p>}
    </>
  )
}

const whenText = ({ timing }: SignalState): string =>
  !timing || timing.isOpen ? 'What is said here also goes to your phone, through Signal.'
    : timing.when === 'never' ? 'What is said here only goes to your phone after you write from it.'
      : `What is said here goes to your phone when you haven’t used this page for ${timing.minutes} minute${timing.minutes === 1 ? '' : 's'}.`

/** Above the text box of a conversation with agents: what is said there leaves this computer. */
export function PhoneNote() {
  const { signal } = useContext(DirectoryContext)
  if (!signal) return null
  return (
    <div className="phone-note">
      {signal.status === 'on'
        ? <p role="status">{whenText(signal)}</p>
        : <p className="error" role="status">Signal isn’t connected, so nothing goes to your phone. {signal.status === 'down' ? 'EverTower tries again by itself, and sends what is missing.' : 'Connect it under Settings.'}</p>}
      <Undelivered />
    </div>
  )
}
