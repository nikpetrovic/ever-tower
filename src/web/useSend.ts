import { useState } from 'react'
import { sendMessage } from './api.ts'
import type { OutgoingMessage } from './api.ts'
import { addressOf, audienceOf } from './draft.ts'
import type { Draft, DraftReceiver } from './draft.ts'
import type { Person } from '../shared/types.ts'

/** Sends a draft. Returns true when the server has it. */
export function useSend(draft: Draft, people: Person[], onDraft: (draft: Draft) => void, { chat, isChat }: { chat?: string; /** Goes to all members, whatever the text says. */ isChat: boolean }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const send = async (receivers: DraftReceiver[], /** In a conversation: who can't be reached now. */ waits: Person[] = []): Promise<boolean> => {
    const message: Omit<OutgoingMessage, 'id'> = {
      to: receivers.map(addressOf), text: draft.text, urgent: draft.urgent, answers: draft.answers?.itemId ?? null, audience: isChat ? null : audienceOf(draft, people), ...(chat && { chat }), ...(draft.edits && { replaces: draft.edits.id }), ...(waits.length > 0 && !draft.urgent && { waits: waits.map((p) => p.id) }),
    }
    // The same message keeps its id, so trying again after a lost connection can't send it twice.
    const content = JSON.stringify(message)
    const lastTry = draft.lastTry?.content === content ? draft.lastTry : { content, id: crypto.randomUUID() }
    onDraft({ ...draft, lastTry })
    setBusy(true)
    setError(null)
    try {
      await sendMessage({ id: lastTry.id, ...message })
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
