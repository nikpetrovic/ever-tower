import { useState } from 'react'
import type { ReactNode } from 'react'
import type { Person } from '../shared/types.ts'
import { ChatButton } from './ChatButton.tsx'
import { Dropdown } from './Dropdown.tsx'
import { ResizablePanel } from './ResizablePanel.tsx'

/** How the Tasks page opens chats. */
export interface TaskChats { /** In the pane beside the tasks. */ here: (person: Person) => Promise<void>; /** Leaves the page for the whole conversation. */ open: (person: Person) => Promise<void>; isOpen: boolean; close: () => void; /** Whom the user chose before. */ last: string }

interface Props { person: Person; people: Person[]; chats: TaskChats; children: ReactNode }

/** A chat with one agent beside the tasks, as wide as "To you". */
export function TaskChatPane({ person, people, chats, children }: Props) {
  const [error, setError] = useState<string | null>(null)
  const choose = async (id: string) => {
    const next = people.find((p) => p.id === id)
    if (!next) return
    setError(null)
    await chats.here(next).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
  }
  return (
    <ResizablePanel className="task-chat" label="Chat">
      <button type="button" className="close" aria-label="Close" onClick={chats.close}>×</button>
      <header>
        <Dropdown label="Chat with" value={person.id} options={people.map((p) => ({ value: p.id, label: p.name, note: `${p.role} in ${p.repo}` }))} onChange={(id) => void choose(id)} />
        <ChatButton person={person} onChat={chats.open} as="open" />
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      {children}
    </ResizablePanel>
  )
}

/** Both ways to talk with someone, for a place on the Tasks page. */
export const ChatLinks = ({ person, chats }: { person: Person; chats: TaskChats }) => (
  <span className="chat-links"><ChatButton person={person} onChat={chats.here} as="here" /><ChatButton person={person} onChat={chats.open} as="open" /></span>
)
