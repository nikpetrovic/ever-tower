import { useState } from 'react'
import { jobOf } from '../shared/profile.ts'
import type { FormEvent } from 'react'
import { isChat } from '../shared/chat.ts'
import type { Conversation, Person } from '../shared/types.ts'
import { createConversation, send } from './api.ts'
import { Modal } from './Modal.tsx'
import { Face, listNames } from './people.tsx'

interface Props { people: Person[]; editing: Conversation | null; onClose: () => void; onSaved: (createdId?: string) => Promise<void> }

export function ConversationDialog({ people, editing, onClose, onSaved }: Props) {
  const [members, setMembers] = useState<string[]>([])
  const [typedName, setTypedName] = useState<string | null>(editing?.name ?? null)
  const [error, setError] = useState<string | null>(null)

  const chosen = people.filter((p) => members.includes(p.id))
  const name = typedName ?? chosen.map((p) => p.name).join(' and ')
  const toggle = (id: string) => setMembers(members.includes(id) ? members.filter((m) => m !== id) : [...members, id])
  const run = async (work: () => Promise<string | void>) => {
    try {
      const createdId = await work()
      onClose()
      await onSaved(createdId ?? undefined)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  const save = (e: FormEvent) => {
    e.preventDefault()
    void run(() => (editing
      ? send('PATCH', `/api/conversations/${editing.id}`, { name })
      : createConversation({ name, members: chosen.map((p) => p.id), updates: 'none' }).then((c) => c.id)))
  }
  const title = editing ? 'Edit conversation' : 'New conversation'
  const ready = name.trim() !== '' && (editing !== null || chosen.length > 0)
  return (
    <Modal label={title} className="dialog" onClose={onClose}>
      <form onSubmit={save}>
        <h1>{title}</h1>
        {!editing && (
          <>
            {chosen.length === 0
              ? <p>Choose one or more people. What you write there goes to all of them.</p>
              : <div className="chosen">{chosen.map((p) => <Face key={p.id} person={p} size={56} />)}<p>What you write there goes to {listNames(chosen)}.</p></div>}
            <div className="choices">
              {people.map((p) => (
                <button key={p.id} type="button" aria-pressed={members.includes(p.id)} onClick={() => toggle(p.id)}>
                  <Face person={p} size={34} />
                  <span>{p.name}<small>{jobOf(p)}</small></span>
                </button>
              ))}
            </div>
          </>
        )}
        <label htmlFor="conversation-name">Name</label>
        <input id="conversation-name" type="text" value={name} maxLength={80} onChange={(e) => setTypedName(e.target.value)} />
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions">
          {editing && isChat(editing) && <button type="button" className="danger" onClick={() => void run(() => send('DELETE', `/api/conversations/${editing.id}`))}>Delete</button>}
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="submit" className="primary" disabled={!ready}>{editing ? 'Save' : 'Create conversation'}</button>
        </div>
      </form>
    </Modal>
  )
}
