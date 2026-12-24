import { useCallback, useMemo, useState } from 'react'
import { selectItems } from '../shared/select.ts'
import type { Filters } from '../shared/select.ts'
import type { Conversation, Item, TowerState } from '../shared/types.ts'
import { ConversationDialog } from './ConversationDialog.tsx'
import { Message } from './Message.tsx'
import { MessageList } from './MessageList.tsx'
import { DirectoryContext } from './people.tsx'
import { Sidebar } from './Sidebar.tsx'
import { useTower } from './useTower.ts'

const KINDS: { kind: Item['kind']; label: string }[] = [
  { kind: 'cross', label: 'Between repos' }, { kind: 'within', label: 'Within a repo' }, { kind: 'update', label: 'Updates' },
]

export function App() {
  const { state, connected, reload } = useTower()
  if (!state) return <p className="starting">Connecting to ever-tower…</p>
  return <Tower state={state} connected={connected} reload={reload} />
}

export function Tower({ state, connected, reload }: { state: TowerState; connected: boolean; reload: () => Promise<void> }) {
  const [currentId, setCurrentId] = useState('everything')
  const [kinds, setKinds] = useState<Filters['kinds']>(new Set(KINDS.map((k) => k.kind)))
  const [dialog, setDialog] = useState<{ editing: Conversation | null } | null>(null)

  const { people, states, conversations, items, warnings } = state
  const conversation = conversations.find((c) => c.id === currentId) ?? conversations[0]!
  const directory = useMemo(() => ({ people, states }), [people, states])
  const repos = useMemo(() => [...new Set(people.map((p) => p.repo))], [people])
  const shown = useMemo(() => selectItems(items, conversation, { kinds, onlyFrom: null }), [items, conversation, kinds])
  const closeDialog = useCallback(() => setDialog(null), [])

  const toggleKind = (kind: Item['kind']) => setKinds(new Set(kinds.has(kind) ? [...kinds].filter((k) => k !== kind) : [...kinds, kind]))

  return (
    <DirectoryContext value={directory}>
      <div className="app">
        <Sidebar conversations={conversations} people={people} current={conversation.id} onChoose={setCurrentId} onNew={() => setDialog({ editing: null })} onPerson={() => {}} />
        <main>
          <header className="top">
            <h1>{conversation.name}</h1>
            {conversation.members !== 'all' && <button type="button" className="quiet" aria-label="Edit conversation" onClick={() => setDialog({ editing: conversation })}>Edit</button>}
            <div className="chips">
              {KINDS.map(({ kind, label }) => <button key={kind} type="button" aria-pressed={kinds.has(kind)} onClick={() => toggleKind(kind)}>{label}</button>)}
            </div>
          </header>
          {!connected && <p className="notice" role="status">Reconnecting… New messages will appear when ever-tower is back.</p>}
          {warnings.map((w) => <p key={w} className="notice" role="status">{w}</p>)}
          <MessageList key={`${conversation.id} ${[...kinds].join()}`} items={shown} render={(item) => <Message item={item} repos={repos} />} />
        </main>
        {dialog && <ConversationDialog people={people} editing={dialog.editing} onClose={closeDialog} onSaved={reload} />}
      </div>
    </DirectoryContext>
  )
}
