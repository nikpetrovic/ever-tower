import { useCallback, useMemo, useState } from 'react'
import { selectItems } from '../shared/select.ts'
import type { Filters } from '../shared/select.ts'
import type { Conversation, Item, TowerState } from '../shared/types.ts'
import { ConversationDialog } from './ConversationDialog.tsx'
import { LanesView } from './LanesView.tsx'
import { Logo } from './Logo.tsx'
import { Message } from './Message.tsx'
import { MessageList } from './MessageList.tsx'
import { DirectoryContext } from './people.tsx'
import { Profile } from './Profile.tsx'
import { Sidebar } from './Sidebar.tsx'
import { useStored } from './useStored.ts'
import { useTower } from './useTower.ts'
import { WindowsView } from './WindowsView.tsx'

const VIEWS = ['List', 'Windows', 'Lanes']
const EVERYTHING = 'everything'
const KINDS: { kind: Item['kind']; label: string }[] = [
  { kind: 'cross', label: 'Between repos' }, { kind: 'within', label: 'Within a repo' }, { kind: 'update', label: 'Updates' },
]

export function App() {
  const { state, connected, reload } = useTower()
  if (!state) return <p className="starting">Connecting to ever-tower…</p>
  return <Tower state={state} connected={connected} reload={reload} />
}

export function Tower({ state, connected, reload }: { state: TowerState; connected: boolean; reload: () => Promise<void> }) {
  const [storedView, setView] = useStored('view', 'List')
  const [currentId, setCurrentId] = useStored('conversation', EVERYTHING)
  const [kinds, setKinds] = useState<Filters['kinds']>(new Set(KINDS.map((k) => k.kind)))
  const [onlyFrom, setOnlyFrom] = useState<string | null>(null)
  const [dialog, setDialog] = useState<{ editing: Conversation | null } | null>(null)
  const [profileId, setProfileId] = useState<string | null>(null)

  const { people, states, conversations, items, warnings } = state
  const view = VIEWS.includes(storedView) ? storedView : 'List'
  const conversation = conversations.find((c) => c.id === currentId) ?? conversations[0]!
  const directory = useMemo(() => ({ people, states, openPerson: setProfileId }), [people, states])
  const repos = useMemo(() => [...new Set(people.map((p) => p.repo))], [people])
  const filters = useMemo(() => ({ kinds, onlyFrom }), [kinds, onlyFrom])
  const filterKey = `${[...kinds].join()} ${onlyFrom}`
  const shown = useMemo(() => selectItems(items, conversation, filters), [items, conversation, filters])
  const closeDialog = useCallback(() => setDialog(null), [])
  const closeProfile = useCallback(() => setProfileId(null), [])

  const toggleKind = (kind: Item['kind']) => setKinds(new Set(kinds.has(kind) ? [...kinds].filter((k) => k !== kind) : [...kinds, kind]))
  const showOnlyFrom = (id: string) => {
    setOnlyFrom(id)
    setCurrentId(EVERYTHING)
    setProfileId(null)
    if (view === 'Windows') setView('List')
  }
  const afterSave = async (createdId?: string) => {
    await reload()
    if (createdId) setCurrentId(createdId)
  }
  const inWindows = view === 'Windows'
  const profile = people.find((p) => p.id === profileId)
  const newConversation = () => setDialog({ editing: null })

  return (
    <DirectoryContext value={directory}>
      <div className="app">
        {!inWindows && <Sidebar conversations={conversations} people={people} current={conversation.id} onChoose={setCurrentId} onNew={newConversation} onPerson={setProfileId} />}
        <main>
          <header className="top">
            {inWindows && <Logo />}
            <h1>{inWindows ? 'Your windows' : conversation.name}</h1>
            {inWindows && <button type="button" className="quiet" onClick={newConversation}>+ New conversation</button>}
            {!inWindows && conversation.members !== 'all' && <button type="button" className="quiet" aria-label="Edit conversation" onClick={() => setDialog({ editing: conversation })}>Edit</button>}
            <div className="chips">
              {onlyFrom && <button type="button" aria-pressed="true" onClick={() => setOnlyFrom(null)}>Only from {people.find((p) => p.id === onlyFrom)?.name} ×</button>}
              {KINDS.map(({ kind, label }) => <button key={kind} type="button" aria-pressed={kinds.has(kind)} onClick={() => toggleKind(kind)}>{label}</button>)}
            </div>
            <div className="views" role="group" aria-label="View">
              {VIEWS.map((v) => <button key={v} type="button" aria-pressed={v === view} onClick={() => setView(v)}>{v}</button>)}
            </div>
          </header>
          {!connected && <p className="notice" role="status">Reconnecting… New messages will appear when ever-tower is back.</p>}
          {warnings.map((w) => <p key={w} className="notice" role="status">{w}</p>)}
          {view === 'List' && <MessageList key={`${conversation.id} ${filterKey}`} items={shown} render={(item) => <Message item={item} repos={repos} />} />}
          {inWindows && <WindowsView conversations={conversations} people={people} items={items} filters={filters} filterKey={filterKey} repos={repos} />}
          {view === 'Lanes' && <LanesView key={`${conversation.id} ${filterKey}`} items={shown} people={people.filter((p) => conversation.members === 'all' || conversation.members.includes(p.id))} repos={repos} />}
        </main>
        {dialog && <ConversationDialog people={people} editing={dialog.editing} onClose={closeDialog} onSaved={afterSave} />}
        {profile && <Profile key={profile.id} person={profile} items={items} state={states.find((s) => s.personId === profile.id) ?? { personId: profile.id, status: 'offline', sessions: [] }} onClose={closeProfile} onSaved={reload} onOnlyFrom={showOnlyFrom} />}
      </div>
    </DirectoryContext>
  )
}
