import { useState } from 'react'
import type { Person } from '../shared/types.ts'

interface Props { person: Person; onChat: (person: Person) => Promise<void>; /** Only the picture, for the menu. */ isSmall?: boolean; /** On the Tasks page: in the pane, as a whole conversation, or the button of the page. */ as?: 'here' | 'open' | 'page' }

export const Bubble = ({ size }: { size: number }) => (
  <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4.500 3.500h11a2 2 0 0 1 2 2v6.500a2 2 0 0 1-2 2H9.500L5.500 17v-3h-1a2 2 0 0 1-2-2V5.500a2 2 0 0 1 2-2Z" /><path d="M6.500 7.300h7M6.500 10.200h4.500" /></svg>
)

function look(name: string, kind: Props['as'] | 'menu') {
  if (kind === 'menu') return { className: 'chat-entry', text: null, label: `Chat with ${name}`, size: 20 }
  if (kind === 'page') return { className: 'button page-chat', text: 'Chat', label: undefined, size: 18 }
  if (kind) return { className: 'chat-link', text: kind === 'here' ? 'Chat here' : 'Open chat', label: `${kind === 'here' ? 'Chat here' : 'Open chat'} with ${name}`, size: kind === 'here' ? 16 : 0 }
  return { className: 'button chat-button', text: `Chat with ${name}`, label: undefined, size: 18 }
}

/** Opens the conversation with only this person. */
export function ChatButton({ person, onChat, isSmall = false, as }: Props) {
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
  const { className, text, label, size } = look(person.name, isSmall ? 'menu' : as)
  return (
    <>
      <button type="button" className={className} aria-label={label} title={isSmall ? label : undefined} disabled={busy} onClick={() => void start()}>{size > 0 && <Bubble size={size} />}{text}</button>
      {error && <p className="error" role="alert">{error}</p>}
    </>
  )
}
