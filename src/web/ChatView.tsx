import { useContext, useMemo } from 'react'
import { gather } from '../shared/broadcast.ts'
import { hasSignal, isOnlySignal } from '../shared/signal.ts'
import type { Conversation, Item, Person } from '../shared/types.ts'
import { AtWork } from './AtWork.tsx'
import { CandidateBar } from './CandidateBar.tsx'
import type { TypedAssignment } from './CandidateBar.tsx'
import { Composer } from './Composer.tsx'
import type { Draft } from './draft.ts'
import { MessageList } from './MessageList.tsx'
import { useNotes } from './Note.tsx'
import { DirectoryContext, listNames } from './people.tsx'
import { PhoneComposer } from './PhoneComposer.tsx'
import { PhoneNote } from './signal.tsx'

interface Props { conversation: Conversation; members: Person[]; /** Only those of this conversation. */ items: Item[]; feed: Item[]; draft: Draft; onDraft: (draft: Draft) => void; typed: TypedAssignment | undefined; onTyped: (typed: TypedAssignment) => void; /** A candidate was employed, or not. */ onDecided: () => Promise<void> }

/** In their own conversation, a candidate can be answered like everyone else. */
export function ChatView(props: Props) {
  const directory = useContext(DirectoryContext)
  const candidate = props.members.find((p) => p.candidate)
  const value = useMemo(() => (candidate ? { ...directory, people: [...directory.people, candidate] } : directory), [directory, candidate])
  return <DirectoryContext value={value}><Chat {...props} candidate={candidate} /></DirectoryContext>
}

/** A regular chat between the user and a few agents. */
function Chat({ conversation, members, items, feed, draft, onDraft, typed, onTyped, onDecided, candidate }: Props & { candidate: Person | undefined }) {
  const messages = useMemo(() => gather(items, { tagged: true }), [items])
  const isPhone = isOnlySignal(conversation)
  const { note, waitsForYou, failure } = useNotes({ feed, draft, onDraft, chatSize: isPhone ? 1 : members.length })
  return (
    <div className="chat">
      <MessageList items={messages} label={`Chat: ${conversation.name}`} empty={isPhone ? 'What you write here goes to your phone, and what you write there appears here.' : candidate && members.length > 1 ? `${listNames(members.filter((p) => p !== candidate))} will introduce the work to ${candidate.name}. You can write at any time.` : candidate ? `Tell ${candidate.name} what you need. They will ask about the goal and the limits before you employ them.` : `${listNames(members)} will get what you write here. What they said before is in “Home”.`}
        render={note} waitsFor={waitsForYou} endAfterSending placeKey={`chatPlace:${conversation.id}`} answering={draft.answers?.itemId} />
      <AtWork people={members} />
      {failure}
      {candidate && <CandidateBar person={candidate} guests={members.filter((p) => p !== candidate).map((p) => p.id)} chat={conversation.id} items={items} typed={typed} onTyped={onTyped} onChanged={onDecided} />}
      {hasSignal(conversation) && !isPhone && <PhoneNote />}
      {isPhone ? <PhoneComposer chat={conversation.id} draft={draft} onDraft={onDraft} /> : <Composer feed={feed} draft={draft} onDraft={onDraft} chat={{ id: conversation.id, members }} />}
    </div>
  )
}
