import { useState } from 'react'
import type { PhoneTiming, SignalState } from '../shared/types.ts'
import { send } from './api.ts'
import { Dropdown } from './Dropdown.tsx'

const NAMES: Record<PhoneTiming['when'], string> = { auto: 'Automatic', always: 'Always', never: 'Never' }
const MINUTES = [5, 10, 15, 30, 60]

export const hasPhone = (signal: SignalState | undefined): signal is SignalState & { timing: PhoneTiming } => signal?.timing !== undefined && ['on', 'down'].includes(signal.status)

/** What the phone does now, in a few words. */
export const phoneNow = ({ when, isOpen }: PhoneTiming): string => (isOpen ? 'Gets your messages now' : when === 'never' ? 'Gets no messages' : 'Quiet while you’re here')

/** Chooses when messages go to the phone. The settings also have the minutes. */
export function PhoneSwitch({ timing, withMinutes = false }: { timing: PhoneTiming; withMinutes?: boolean }) {
  const [error, setError] = useState<string | null>(null)
  const { when, minutes } = timing
  const save = (next: Partial<PhoneTiming>) =>
    void send('PUT', '/api/signal/timing', { when, minutes, ...next }).then(() => setError(null), (e: unknown) => setError(e instanceof Error ? e.message : String(e)))
  const choices = [...new Set([...MINUTES, minutes])].toSorted((a, b) => a - b)
  return (
    <>
      <div className="views phone-switch" role="group" aria-label="Messages to your phone">
        {(Object.keys(NAMES) as PhoneTiming['when'][]).map((w) => <button key={w} type="button" aria-pressed={w === when} onClick={() => save({ when: w })}>{NAMES[w]}</button>)}
      </div>
      {withMinutes && <Dropdown label="Minutes without using this page" value={String(minutes)} options={choices.map((m) => ({ value: String(m), label: `${m} minutes` }))} disabled={when !== 'auto'} onChange={(m) => save({ minutes: Number(m) })} />}
      {error && <p className="error" role="alert">{error}</p>}
    </>
  )
}
