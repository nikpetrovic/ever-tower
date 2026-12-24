import { useRef, useState } from 'react'
import { sendMessage } from './api.ts'
import type { OutgoingMessage } from './api.ts'
import type { Draft, DraftReceiver } from './draft.ts'

/** Sends a draft. Returns true when the server has it. */
export function useSend(draft: Draft) {
  const lastTry = useRef<{ content: string; id: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const send = async (receivers: DraftReceiver[]): Promise<boolean> => {
    const message: Omit<OutgoingMessage, 'id'> = {
      to: receivers.map((r) => ({ personId: r.person.id, session: r.session! })), text: draft.text, urgent: draft.urgent, answers: draft.answers?.itemId ?? null,
    }
    // The same message keeps its id, so trying again after a lost connection can't send it twice.
    const content = JSON.stringify(message)
    if (lastTry.current?.content !== content) lastTry.current = { content, id: crypto.randomUUID() }
    setBusy(true)
    setError(null)
    try {
      await sendMessage({ id: lastTry.current.id, ...message })
      lastTry.current = null
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      return false
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, send, clearError: () => setError(null) }
}
