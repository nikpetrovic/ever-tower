import { useState } from 'react'
import type { Person } from '../shared/types.ts'

interface Props { person: Person; onChat: (person: Person) => Promise<void>; /** Only the picture, for the menu. */ isSmall?: boolean }

const Bubble = ({ size }: { size: number }) => (
  <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4.500 3.500h11a2 2 0 0 1 2 2v6.500a2 2 0 0 1-2 2H9.500L5.500 17v-3h-1a2 2 0 0 1-2-2V5.500a2 2 0 0 1 2-2Z" /><path d="M6.500 7.300h7M6.500 10.200h4.500" /></svg>
)

/** Opens the conversation with only this person. */
export function ChatButton({ person, onChat, isSmall = false }: Props) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const start = async () => {
    setBusy(true)
    setError(null)
    try {
      await onChat(person)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const label = `Chat with ${person.name}`
  return (
    <>
      <button type="button" className={isSmall ? 'chat-entry' : 'button chat-button'} aria-label={isSmall ? label : undefined} title={isSmall ? label : undefined} disabled={busy} onClick={() => void start()}><Bubble size={isSmall ? 20 : 18} />{!isSmall && label}</button>
      {error && <p className="error" role="alert">{error}</p>}
    </>
  )
}
