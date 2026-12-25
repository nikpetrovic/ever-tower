import { useMemo } from 'react'
import { gather } from '../shared/broadcast.ts'
import type { Conversation, Item, Person } from '../shared/types.ts'
import { Composer } from './Composer.tsx'
import type { Draft } from './draft.ts'
import { MessageList } from './MessageList.tsx'
import { useNotes } from './Note.tsx'
import { listNames } from './people.tsx'

interface Props { conversation: Conversation; members: Person[]; /** Only those of this conversation. */ items: Item[]; feed: Item[]; draft: Draft; onDraft: (draft: Draft) => void }

/** A regular chat between the user and a few agents. */
export function ChatView({ conversation, members, items, feed, draft, onDraft }: Props) {
  const messages = useMemo(() => gather(items, { tagged: true }), [items])
  const { note, waitsForYou, failure } = useNotes({ feed, draft, onDraft, chatSize: members.length })
  return (
    <div className="chat">
      <MessageList items={messages} label={`Chat: ${conversation.name}`} empty={`${listNames(members)} will get what you write here. What they said before is in “Everything”.`}
        render={note} waitsFor={waitsForYou} placeKey={`chatPlace:${conversation.id}`} answering={draft.answers?.itemId} />
      {failure}
      <Composer feed={feed} draft={draft} onDraft={onDraft} chat={{ id: conversation.id, members }} />
    </div>
  )
}
