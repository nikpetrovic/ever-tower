import { gather } from '../shared/broadcast.ts'
import { isChat } from '../shared/chat.ts'
import { hasSignal } from '../shared/signal.ts'
import { selectItems } from '../shared/select.ts'
import type { Filters } from '../shared/select.ts'
import type { Conversation, Item, Person } from '../shared/types.ts'
import { AtWork } from './AtWork.tsx'
import { Message } from './Message.tsx'
import { MessageList } from './MessageList.tsx'
import { PersonButton } from './people.tsx'
import { SignalFace } from './SignalFace.tsx'

interface Props { conversations: Conversation[]; people: Person[]; items: Item[]; filters: Filters; filterKey: string; repos: string[] }

/** One column per saved conversation, side by side. */
export function WindowsView({ conversations, people, items, filters, filterKey, repos }: Props) {
  const saved = conversations.filter((c) => c.members !== 'all')
  return (
    <div className="windows">
      {saved.length === 0 && <p className="empty">No windows yet. Create a conversation to open one.</p>}
      {saved.map((c) => (
        <section key={c.id} className="window" aria-label={c.name}>
          <header>
            <h2>{c.name}</h2>
            {people.filter((p) => c.members.includes(p.id)).map((p) => <PersonButton key={p.id} person={p} size={28} />)}
            {hasSignal(c) && <SignalFace size={28} />}
          </header>
          <MessageList key={filterKey} items={gather(selectItems(items, c, filters), { tagged: isChat(c) })} render={(item) => <Message item={item} repos={repos} />} />
          <AtWork people={people.filter((p) => c.members.includes(p.id))} />
        </section>
      ))}
    </div>
  )
}
