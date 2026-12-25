import { useCallback, useMemo, useState } from 'react'
import { gather } from '../shared/broadcast.ts'
import { attachReactions } from '../shared/reactions.ts'
import { selectItems } from '../shared/select.ts'
import type { Filters } from '../shared/select.ts'
import type { Conversation, Item, RunningAgent, TowerState } from '../shared/types.ts'
import { AgentDialog } from './AgentDialog.tsx'
import { ConversationDialog } from './ConversationDialog.tsx'
import { EMPTY_DRAFT } from './draft.ts'
import { LanesView } from './LanesView.tsx'
import { Logo } from './Logo.tsx'
import { Message } from './Message.tsx'
import { MessageList } from './MessageList.tsx'
import { DirectoryContext } from './people.tsx'
import { Profile } from './Profile.tsx'
import { RoleDialog } from './RoleDialog.tsx'
import { Sidebar } from './Sidebar.tsx'
import { ToYouPanel } from './ToYouPanel.tsx'
import { useNewAgents } from './useNewAgents.ts'
import { useStored } from './useStored.ts'
import { useTower } from './useTower.ts'
import { WindowsView } from './WindowsView.tsx'

const VIEWS = ['List', 'Windows', 'Lanes']
const EVERYTHING = 'everything'
const KINDS: { kind: Item['kind']; label: string }[] = [
  { kind: 'cross', label: 'Between repos' }, { kind: 'within', label: 'Within a repo' }, { kind: 'update', label: 'Updates' }, { kind: 'closing', label: 'Closing replies' },
]
/** Closing replies are written to the user, so they are in the "To you" panel. The main window has them only after "Show in list". */
const AT_FIRST = KINDS.map((k) => k.kind).filter((k) => k !== 'closing')

export function App() {
  const { state, connected, reload } = useTower()
  if (!state) return <p className="starting">Connecting to ever-tower…</p>
  return <Tower state={state} connected={connected} reload={reload} />
}

export function Tower({ state, connected, reload }: { state: TowerState; connected: boolean; reload: () => Promise<void> }) {
  const [storedView, setView] = useStored('view', 'List')
  const [currentId, setCurrentId] = useStored('conversation', EVERYTHING)
  const [kinds, setKinds] = useState<Filters['kinds']>(new Set(AT_FIRST))
  const [onlyFrom, setOnlyFrom] = useState<string | null>(null)
  const [dialog, setDialog] = useState<{ editing: Conversation | null } | null>(null)
  const [toYou, setToYou] = useStored('toYou', 'open')
  // Kept here, so that it survives closing the panel.
  const [draft, setDraft] = useState(EMPTY_DRAFT)
  const [target, setTarget] = useState<string | null>(null)
  const [profileId, setProfileId] = useState<string | null>(null)

  const { people, states, yourPhoto, conversations, warnings, running, roles } = state
  const items = useMemo(() => attachReactions(state.items), [state.items])
  const [showsRoles, setShowsRoles] = useState(false)
  const closeRoles = useCallback(() => setShowsRoles(false), [])
  // Kept as it was: the dialog stays open when the agent stops.
  const [agent, setAgent] = useState<RunningAgent | null>(null)
  const { unseen, markSeen } = useNewAgents(running)
  const openAgent = (r: RunningAgent) => { markSeen(r.sessionId); setAgent(r) }
  const closeAgent = useCallback(() => setAgent(null), [])
  const view = VIEWS.includes(storedView) ? storedView : 'List'
  const conversation = conversations.find((c) => c.id === currentId) ?? conversations[0]!
  const directory = useMemo(() => ({ people, states, yourPhoto, openPerson: setProfileId }), [people, states, yourPhoto])
  const repos = useMemo(() => [...new Set(people.map((p) => p.repo))], [people])
  const filters = useMemo(() => ({ kinds, onlyFrom }), [kinds, onlyFrom])
  const filterKey = `${[...kinds].join()} ${onlyFrom}`
  const shown = useMemo(() => gather(selectItems(items, conversation, filters)), [items, conversation, filters])
  const closeDialog = useCallback(() => setDialog(null), [])
  const forYou = useMemo(() => items.filter((i) => i.kind === 'closing' || i.forYou !== null || i.outgoing).toSorted((a, b) => a.at.localeCompare(b.at)), [items])
  const openCount = forYou.filter((i) => i.forYou === 'open').length
  const clearTarget = useCallback(() => setTarget(null), [])
  const closeProfile = useCallback(() => setProfileId(null), [])

  const toggleKind = (kind: Item['kind']) => setKinds(new Set(kinds.has(kind) ? [...kinds].filter((k) => k !== kind) : [...kinds, kind]))
  const showOnlyFrom = (id: string) => {
    setOnlyFrom(id)
    setCurrentId(EVERYTHING)
    setProfileId(null)
    if (view === 'Windows') setView('List')
  }
  const showInList = (id: string) => {
    setView('List')
    setCurrentId(EVERYTHING)
    setKinds(new Set(items.find((i) => i.id === id)?.kind === 'closing' ? [...AT_FIRST, 'closing'] : AT_FIRST))
    setOnlyFrom(null)
    setTarget(id)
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
        {!inWindows && <Sidebar conversations={conversations} people={people} running={running} current={conversation.id} onChoose={setCurrentId} onNew={newConversation} onPerson={setProfileId} onAgent={openAgent} onRoles={() => setShowsRoles(true)} />}
        <main>
          <header className="top">
            {inWindows && <Logo />}
            <h1>{inWindows ? 'Your windows' : conversation.name}</h1>
            {inWindows && <button type="button" className="quiet" onClick={newConversation}>+ New conversation</button>}
            {!inWindows && conversation.members !== 'all' && <button type="button" className="quiet" aria-label="Edit conversation" onClick={() => setDialog({ editing: conversation })}>Edit</button>}
            <div className="chips">
              {onlyFrom && <button type="button" aria-pressed="true" onClick={() => setOnlyFrom(null)}>Only from {people.find((p) => p.id === onlyFrom)?.name} ×</button>}
              {KINDS.filter(({ kind }) => kind !== 'closing' || kinds.has(kind)).map(({ kind, label }) => <button key={kind} type="button" aria-pressed={kinds.has(kind)} onClick={() => toggleKind(kind)}>{label}</button>)}
            </div>
            <div className="views" role="group" aria-label="View">
              {VIEWS.map((v) => <button key={v} type="button" aria-pressed={v === view} onClick={() => setView(v)}>{v}</button>)}
            </div>
            {unseen.length > 0 && <button type="button" className="new-agents" onClick={() => openAgent(unseen[0]!)}>{unseen.length} new agent{unseen.length > 1 && 's'}</button>}
            <button type="button" className={openCount > 0 ? 'to-you-button waiting' : 'to-you-button'} aria-pressed={toYou === 'open'} onClick={() => setToYou(toYou === 'open' ? 'closed' : 'open')}>To you ({openCount})</button>
          </header>
          {!connected && <p className="notice" role="status">Reconnecting… New messages will appear when ever-tower is back.</p>}
          {warnings.map((w) => <p key={w} className="notice" role="status">{w}</p>)}
          {view === 'List' && <MessageList key={`${conversation.id} ${filterKey}`} items={shown} target={target} onTargetShown={clearTarget} render={(item) => <Message item={item} repos={repos} />} />}
          {inWindows && <WindowsView conversations={conversations} people={people} items={items} filters={filters} filterKey={filterKey} repos={repos} />}
          {view === 'Lanes' && <LanesView key={`${conversation.id} ${filterKey}`} conversationId={conversation.id} items={shown} people={people.filter((p) => conversation.members === 'all' || conversation.members.includes(p.id))} repos={repos} />}
        </main>
        {dialog && <ConversationDialog people={people} editing={dialog.editing} onClose={closeDialog} onSaved={afterSave} />}
        {showsRoles && <RoleDialog roles={roles} people={people} onClose={closeRoles} onSaved={reload} />}
        {agent && <AgentDialog key={agent.sessionId} agent={running.find((r) => r.sessionId === agent.sessionId) ?? agent} roles={roles} people={people} onClose={closeAgent} onAdded={reload} />}
        {toYou === 'open' && !profile && <ToYouPanel items={forYou} feed={items} draft={draft} onDraft={setDraft} onClose={() => setToYou('closed')} onShow={showInList} />}
        {profile && <Profile key={profile.id} person={profile} roles={roles} items={items} state={states.find((s) => s.personId === profile.id) ?? { personId: profile.id, status: 'offline', sessions: [] }} onClose={closeProfile} onSaved={reload} onOnlyFrom={showOnlyFrom} />}
      </div>
    </DirectoryContext>
  )
}
