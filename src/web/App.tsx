import type { CSSProperties } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { gather } from '../shared/broadcast.ts'
import { countForUser } from '../shared/holdUps.ts'
import { directChat, isChat } from '../shared/chat.ts'
import { attachReactions } from '../shared/reactions.ts'
import { selectItems } from '../shared/select.ts'
import type { Filters } from '../shared/select.ts'
import type { Console, Conversation, Item, Person, RunningAgent, TowerState } from '../shared/types.ts'
import { AgentDialog } from './AgentDialog.tsx'
import { ReplaceDialog, ReplacementNotice } from './ReplaceDialog.tsx'
import { DuplicatesDialog } from './Duplicates.tsx'
import { CandidateDialog } from './CandidateDialog.tsx'
import type { TypedAssignment } from './CandidateBar.tsx'
import { ChatView } from './ChatView.tsx'
import { hasSignal, isSignalItem } from '../shared/signal.ts'
import { canJoin } from './signal.tsx'
import { SignalDialog } from './SignalDialog.tsx'
import { SignalFace } from './SignalFace.tsx'
import { ConversationDialog } from './ConversationDialog.tsx'
import { EMPTY_DRAFT, sessionOf as nameOfSession, withAnswer } from './draft.ts'
import { placeOf, toolOf } from '../shared/asks.ts'
import type { Draft } from './draft.ts'
import { LanesView } from './LanesView.tsx'
import { parseChoice, showEveryone } from './lanes.ts'
import { Logo } from './Logo.tsx'
import { Message } from './Message.tsx'
import { AtWork } from './AtWork.tsx'
import { MessageList } from './MessageList.tsx'
import { DirectoryContext, PersonButton } from './people.tsx'
import { Profile } from './Profile.tsx'
import { ReadingContext, useReadMessages } from './reading.ts'
import { RoleDialog } from './RoleDialog.tsx'
import { createConversation, send } from './api.ts'
import { SettingsPage } from './SettingsPage.tsx'
import { Sidebar } from './Sidebar.tsx'
import { ToYouPanel } from './ToYouPanel.tsx'
import { useNewAgents } from './useNewAgents.ts'
import { useChosenSessions } from './useChosenSessions.ts'
import { useStored } from './useStored.ts'
import { leads } from '../shared/workflows.ts'
import { useTower } from './useTower.ts'
import { WorkflowDialog } from './WorkflowDialog.tsx'
import { GroupsDialog } from './GroupsDialog.tsx'
import { TrashPage } from './TrashPage.tsx'
import type { GroupState } from '../shared/groups.ts'
import { MENU, useMenuWidth, widestMenu } from './menuWidth.ts'
import { ResizeEdge } from './ResizeEdge.tsx'
import { TaskChatPane } from './TaskChatPane.tsx'
import type { TaskChats } from './TaskChatPane.tsx'
import { TasksPage } from './TasksPage.tsx'
import { TasksContext } from './RestCard.tsx'
import { usePage } from './usePage.ts'
import { useUsing } from './useUsing.ts'
import { useUnread } from './useUnread.ts'
import { Welcome } from './Welcome.tsx'
import { WindowsView } from './WindowsView.tsx'

const VIEWS = ['List', 'Windows', 'Lanes']
const VIEW_HELP: Record<string, string> = { List: 'Everything the agents write to you and to each other, by time', Windows: 'Several conversations side by side', Lanes: 'One column for each agent' }
const TASKS_PAGE = '#tasks'
const EVERYTHING = 'everything'
const KINDS: { kind: Item['kind']; label: string }[] = [
  { kind: 'cross', label: 'Between repos' }, { kind: 'within', label: 'Within a repo' }, { kind: 'update', label: 'Updates' }, { kind: 'closing', label: 'Closing replies' },
]

export function App() {
  const { state, connected, reload } = useTower()
  if (!state) return <p className="starting">Connecting to ever-tower…</p>
  return <Tower state={state} connected={connected} reload={reload} />
}

/** Its folder is not known here; the dialog asks for it. */
const sessionOf = ({ repo, tool }: Person, { sessionId, name, status }: Console): RunningAgent =>
  ({ sessionId: sessionId!, name, project: repo, path: '…', status, ...(tool && { tool }) })

const Notices = ({ connected, warnings }: { connected: boolean; warnings: string[] }) => (
  <>
    {!connected && <p className="notice" role="status">Reconnecting… New messages will appear when ever-tower is back.</p>}
    {warnings.map((w) => <p key={w} className="notice" role="status">{w}</p>)}
  </>
)

export function Tower({ state, connected, reload }: { state: TowerState; connected: boolean; reload: () => Promise<void> }) {
  const [storedView, setView] = useStored('view', 'List')
  const [currentId, storeCurrentId] = useStored('conversation', EVERYTHING)
  const [menuWidth, setMenuWidth] = useMenuWidth()
  const { tasksPlace, setTasksPlace, isOnSettings, openSettings, isOnTrash, openTrash, closePage } = usePage()
  const setCurrentId = (id: string) => { closePage(); storeCurrentId(id) }
  /** What the user has turned off, so that everything is shown at first. */
  const [turnedOff, setTurnedOff] = useStored('kindsOff', '')
  const kinds = useMemo(() => new Set(KINDS.map((k) => k.kind).filter((k) => !turnedOff.split(' ').includes(k))), [turnedOff])
  const [onlyFrom, setOnlyFrom] = useState<string | null>(null)
  const [dialog, setDialog] = useState<{ editing: Conversation | null } | null>(null)
  const [toYou, setToYou] = useStored('toYou', 'open')
  // Kept here, so that they survive closing the panel. Every chat has its own.
  const [drafts, setDrafts] = useState<Readonly<Record<string, Draft>>>({})
  const [target, setTarget] = useState<string | null>(null)
  const [profileId, setProfileId] = useState<string | null>(null)

  const { states, chooseSession } = useChosenSessions(state.states)
  const { people: everyone, yourPhoto, warnings, running, roles } = state
  const people = useMemo(() => everyone.filter((p) => !p.former && !p.candidate), [everyone])
  const candidates = useMemo(() => everyone.filter((p) => p.candidate), [everyone])
  const allItems = useMemo(() => attachReactions(state.items), [state.items])
  /** What is said with candidates is only in their own conversations. */
  const items = useMemo(() => {
    const isCandidate = (p: Item['to']) => p?.type === 'person' && candidates.some((c) => c.id === p.personId)
    return candidates.length === 0 ? allItems : allItems.filter((i) => !isCandidate(i.from) && !isCandidate(i.to))
  }, [allItems, candidates])
  const [typed, setTyped] = useState<Readonly<Record<string, TypedAssignment>>>({})
  /** Someone who needs a successor, or nobody in particular. */
  const [isMeeting, setMeeting] = useState<{ succeeds?: Person; group?: GroupState } | false>(false)
  const changes = (state.replacements ?? []).map((r) => <ReplacementNotice key={r.id} replacement={r} people={everyone} onChanged={reload} />)
  const [replacing, setReplacing] = useState<Person | null>(null)
  const closeReplacing = useCallback(() => setReplacing(null), [])
  // Who is in the team changes on the server, some time after the confirmation.
  const stages = (state.replacements ?? []).map((r) => `${r.id} ${r.stage}`).join()
  const knownStages = useRef(stages)
  useEffect(() => {
    if (knownStages.current === stages) return
    knownStages.current = stages
    void reload()
  }, [stages, reload])
  const closeMeeting = useCallback(() => setMeeting(false), [])
  /** Without groups of people who aren't here. */
  const inUse = useMemo(() => state.conversations.filter((c) => c.members === 'all' || isChat(c) || everyone.some((p) => c.members.includes(p.id))), [state.conversations, everyone])
  const conversations = useMemo(() => inUse.filter((c) => !c.closed), [inUse])
  const [showsRoles, setShowsRoles] = useState(false)
  const [showsWorkflows, setShowsWorkflows] = useState(false)
  const [showsSignal, setShowsSignal] = useState(false)
  const closeSignal = useCallback(() => setShowsSignal(false), [])
  const closeRoles = useCallback(() => setShowsRoles(false), [])
  const isOnTasks = tasksPlace !== null && state.queue !== undefined
  /** Something else than a conversation. */
  const isOnPage = isOnTasks || isOnSettings || isOnTrash
  const closeWorkflows = useCallback(() => setShowsWorkflows(false), [])
  /** What is due and when it last ran changes while the page is open. */
  const openWorkflows = () => { setShowsWorkflows(true); void reload() }
  const [showsGroups, setShowsGroups] = useState(false)
  const closeGroups = useCallback(() => setShowsGroups(false), [])
  const openGroups = () => { setShowsGroups(true); void reload() }
  // Kept as it was: the dialog stays open when the agent stops.
  const [agent, setAgent] = useState<RunningAgent | null>(null)
  const { unseen, markSeen } = useNewAgents(running)
  const openAgent = (r: RunningAgent) => { markSeen(r.sessionId); setAgent(r) }
  const closeAgent = useCallback(() => setAgent(null), [])
  const conversation = conversations.find((c) => c.id === currentId) ?? conversations[0]!
  const chat = isChat(conversation) ? conversation : null
  const view = chat ? 'Chat' : VIEWS.includes(storedView) ? storedView : 'List'
  /** With whom the user chats beside the tasks. Empty while that is closed. */
  const [tasksChat, setTasksChat] = useStored('tasksChat', '')
  const [lastTasksChat, setLastTasksChat] = useStored('tasksChatLast', '')
  /** A message the user wants to answer or see in "To you", for as long as they stay where they found it. A new object each time, so that it is shown again. */
  const [asked, setAsked] = useState<{ id: string; where: string } | null>(null)
  const where = isOnTasks ? TASKS_PAGE : isOnPage ? '' : conversation.id
  const askedHere = asked?.where === where ? asked : null
  const partner = isOnTasks && profileId === null && !askedHere ? people.find((p) => p.id === tasksChat) : undefined
  /** The chat on the screen: the conversation itself, or the one beside the tasks. */
  const openChat = isOnPage ? (partner && directChat(conversations, partner.id)) ?? null : chat
  const draftKey = openChat?.id ?? EVERYTHING
  const draft = drafts[draftKey] ?? EMPTY_DRAFT
  const setDraft = (next: Draft) => setDrafts((all) => ({ ...all, [draftKey]: next }))
  const isMember = (p: Person) => conversation.members === 'all' || conversation.members.includes(p.id)
  const showEveryoneInLanes = () => {
    // The lanes read it when they open for the other conversation.
    const key = `lanes:${EVERYTHING}`
    const choice = showEveryone(people, parseChoice(localStorage.getItem(key) ?? ''))
    localStorage.setItem(key, choice ? JSON.stringify(choice) : '')
    setCurrentId(EVERYTHING)
  }
  /** A candidate has no profile yet, only their conversation. */
  const chatWith = (id: string) => state.conversations.find((c) => isChat(c) && c.members.includes(id))?.id
  const openPerson = (id: string) => {
    const chatId = candidates.some((p) => p.id === id) ? chatWith(id) : undefined
    if (chatId) setCurrentId(chatId)
    else setProfileId(id)
  }
  const [suggestions, setSuggestions] = useStored('suggestions', 'on')
  const suggests = suggestions === 'on'
  const [sessionsOf, setSessionsOf] = useState<string | null>(null)
  const closeSessions = useCallback(() => setSessionsOf(null), [])
  const openMessage = (id: string) => {
    const item = allItems.find((i) => i.id === id)
    if (!item) return
    setProfileId(null)
    setAsked({ id, where })
    if (!isOnPage) setToYou('open')
    const { from } = item
    const author = from.type === 'person' && !item.outgoing ? people.find((p) => p.id === from.personId) : undefined
    const place = author && placeOf(item, states.find((s) => s.personId === author.id), toolOf(item, author))?.place
    // The panel always has this draft, also where a chat is open now.
    setDrafts((all) => {
      const before = all[EVERYTHING] ?? EMPTY_DRAFT
      return !author || place === 'console' || before.edits ? all : { ...all, [EVERYTHING]: withAnswer(before, item, nameOfSession(item, states)) }
    })
  }
  const directory = useMemo(() => ({ openMessage, people, everyone, states, yourPhoto, openPerson, chooseSession, showSessions: setSessionsOf, suggests, signal: state.signal }), [people, everyone, states, yourPhoto, state.conversations, suggests, state.signal, allItems, where])
  const reading = useReadMessages()
  useUsing(state.signal)
  const repos = useMemo(() => [...new Set(people.map((p) => p.repo))], [people])
  const filters = useMemo(() => ({ kinds, onlyFrom }), [kinds, onlyFrom])
  const filterKey = `${[...kinds].join()} ${onlyFrom}`
  const shown = useMemo(() => gather(selectItems(items, conversation, filters)), [items, conversation, filters])
  const closeDialog = useCallback(() => setDialog(null), [])
  const allForYou = useMemo(() => allItems.filter((i) => (i.kind === 'closing' && i.to !== null) || i.forYou !== null || i.outgoing || isSignalItem(i)).toSorted((a, b) => a.at.localeCompare(b.at)), [allItems])
  const forYou = useMemo(() => { const known = new Set(items); return allForYou.filter((i) => known.has(i) && !isSignalItem(i)) }, [allForYou, items])
  const openCount = forYou.filter((i) => i.forYou === 'open').length
  const clearTarget = useCallback(() => setTarget(null), [])
  const closeProfile = useCallback(() => setProfileId(null), [])
  // The windows show several conversations at once, so they have the panel too.
  const hasPanel = conversation.id === EVERYTHING || view === 'Windows'
  const showsPanel = everyone.length > 0 && profileId === null && (askedHere !== null || (!isOnPage && hasPanel && toYou === 'open'))
  const chatItems = useMemo(() => (openChat ? selectItems(allItems, openChat, filters) : []), [allItems, openChat, filters])
  const toYouItems = useMemo(() => forYou.filter((i) => !i.outgoing), [forYou])
  const windows = useMemo(() => conversations.filter((c) => !candidates.some((p) => c.members.includes(p.id))), [conversations, candidates])
  const inChats = useMemo(() => allForYou.filter((i) => !i.outgoing), [allForYou])
  const onScreen = useMemo(() => {
    if (openChat) return chatItems.filter((i) => !i.outgoing)
    if (isOnPage) return showsPanel ? toYouItems : []
    // Only what the windows show, so without the kinds that are turned off.
    const inWindows = view === 'Windows' ? windows.filter(isChat).flatMap((c) => selectItems(items, c, filters)) : []
    return [...(showsPanel ? toYouItems : []), ...inWindows.filter((i) => !i.outgoing)]
  }, [isOnPage, openChat, chatItems, showsPanel, toYouItems, view, windows, items, filters])
  const countUnread = useUnread(inChats, onScreen)
  const unread = Object.fromEntries(state.conversations.flatMap((c) => (c.id === EVERYTHING ? [[c.id, countUnread(toYouItems)]] : isChat(c) ? [[c.id, countUnread(inChats.filter((i) => i.chat === c.id))]] : [])))

  const toggleKind = (kind: Item['kind']) => setTurnedOff(KINDS.map((k) => k.kind).filter((k) => kinds.has(k) === (k === kind)).join(' '))
  const showOnlyFrom = (id: string) => {
    setOnlyFrom(id)
    setCurrentId(EVERYTHING)
    setProfileId(null)
    if (view === 'Windows') setView('List')
  }
  const showInList = (id: string) => {
    setView('List')
    setCurrentId(EVERYTHING)
    const kind = items.find((i) => i.id === id)?.kind
    if (kind && !kinds.has(kind)) toggleKind(kind)
    setOnlyFrom(null)
    setTarget(id)
  }
  const afterSave = async (createdId?: string) => {
    await reload()
    if (createdId) setCurrentId(createdId)
  }
  const setClosed = async ({ id }: Conversation, closed: boolean) => {
    await send('PATCH', `/api/conversations/${id}`, { closed })
    await reload()
    if (!closed) setCurrentId(id)
    else if (id === conversation.id) setCurrentId(EVERYTHING)
  }
  /** Whose text box gets the cursor once it is there. */
  const [typesIn, setTypesIn] = useState<string | null>(null)
  useEffect(() => {
    if (typesIn === null || openChat?.id !== typesIn) return
    document.querySelector<HTMLElement>('.chat textarea')?.focus()
    setTypesIn(null)
  }, [typesIn, openChat?.id])
  /** Their conversation, which is there and open afterwards. */
  const readyChat = async (person: Person): Promise<string> => {
    const before = directChat(state.conversations, person.id)
    if (before && !before.closed) return before.id
    if (before) await send('PATCH', `/api/conversations/${before.id}`, { closed: false })
    const id = before?.id ?? (await createConversation({ name: person.name, members: [person.id], updates: 'none' })).id
    await reload()
    return id
  }
  const startChat = async (person: Person) => {
    const id = await readyChat(person)
    setCurrentId(id)
    setProfileId(null)
    setTypesIn(id)
  }
  const chatBesideTasks = async (person: Person) => {
    const id = await readyChat(person)
    setTasksChat(person.id)
    setLastTasksChat(person.id)
    setAsked(null)
    setProfileId(null)
    setTypesIn(id)
  }
  const taskChats: TaskChats = { here: chatBesideTasks, open: startChat, isOpen: isOnTasks && openChat !== null, close: () => setTasksChat(''), last: lastTasksChat }
  const [metId, setMetId] = useState<string | null>(null)
  // Their conversation can only be opened once it is known here.
  const metChat = metId === null ? undefined : chatWith(metId)
  useEffect(() => {
    if (!metChat) return
    setCurrentId(metChat)
    setMetId(null)
  }, [metChat, setCurrentId])
  const isNew = everyone.length === 0 && !chat
  const inWindows = view === 'Windows' && !isNew && !isOnPage
  const profile = everyone.find((p) => p.id === profileId)
  const chatView = openChat && <ChatView key={openChat.id} conversation={openChat} members={[...people, ...candidates].filter((p) => openChat.members.includes(p.id))} items={chatItems} feed={allItems} draft={draft} onDraft={setDraft} typed={typed[openChat.id]} onTyped={(t) => setTyped((all) => ({ ...all, [openChat.id]: t }))} onDecided={reload} />
  const newConversation = () => setDialog({ editing: null })

  return (
    <TasksContext value={state.queue?.tasks ?? null}><DirectoryContext value={directory}><ReadingContext value={reading}>
      <div className="app" style={{ '--menu-chosen': `${menuWidth}px` } as CSSProperties}>
        {!inWindows && <div className="menu">
          <Sidebar conversations={inUse} unread={unread} people={people} candidates={candidates} onMeet={() => setMeeting({})} running={running} current={isOnPage ? '' : conversation.id} isOnTasks={isOnTasks} onChoose={setCurrentId} onNew={newConversation} onClosed={setClosed} onPerson={setProfileId} onChat={startChat} onAgent={openAgent} onRoles={() => setShowsRoles(true)} onWorkflows={openWorkflows} onTrash={openTrash} isOnTrash={isOnTrash} onGroups={state.groups && (state.projects.length > 1 || state.groups.length > 0) ? openGroups : undefined} onTasks={state.queue && ((task) => setTasksPlace(task ? { project: task.repo, task: task.id } : {}))} atWork={(state.queue?.tasks ?? []).filter((t) => t.status === 'working' || t.status === 'needsYou').map((task) => ({ task, progress: state.queue?.progress?.[task.id] }))} tasksForYou={state.queue ? countForUser(state.queue.tasks, state.queue.holdUps) : 0} mail={state.mail} onSignal={() => setShowsSignal(true)} places={state.places} isOnSettings={isOnSettings} onSettings={openSettings} />
          <ResizeEdge label="Width of the menu" side="right" width={menuWidth} min={MENU.min} max={widestMenu} standard={MENU.standard} onWidth={setMenuWidth} />
        </div>}
        {isOnTasks && <main>
          <Notices connected={connected} warnings={warnings} />{changes}
          <TasksPage place={tasksPlace} onPlace={setTasksPlace} queue={state.queue!} projects={[...new Set([...state.projects, ...people.filter((p) => leads(p.role)).map((p) => p.repo)])]} people={everyone} workflows={state.workflows ?? []} items={items} onSaved={reload} onShow={openMessage} onMeet={() => setMeeting({})} chats={taskChats} />
        </main>}
        {isOnSettings && <main>
          <Notices connected={connected} warnings={warnings} />{changes}
          <SettingsPage photo={yourPhoto} suggests={suggests} onSuggests={(on) => setSuggestions(on ? 'on' : 'off')} mail={state.mail} signal={state.signal} onSignal={() => setShowsSignal(true)} places={state.places} onSaved={reload} />
        </main>}
        {isOnTrash && <main>
          <Notices connected={connected} warnings={warnings} />{changes}
          <TrashPage onSaved={reload} />
        </main>}
        {!isOnPage && <main>
          <header className="top">
            {inWindows && <Logo />}
            <h1>{isNew ? 'Welcome to EverTower' : inWindows ? 'Your windows' : conversation.name}</h1>
            {inWindows && <button type="button" className="quiet" onClick={newConversation}>+ New conversation</button>}
            {!inWindows && conversation.members !== 'all' && !candidates.some(isMember) && <button type="button" className="quiet" aria-label="Edit conversation" onClick={() => setDialog({ editing: conversation })}>Edit</button>}
            {chat && <div className="chat-members">{hasSignal(chat) && <SignalFace size={34} />}{[...people, ...candidates].filter(isMember).map((p) => <PersonButton key={p.id} person={p} size={34} />)}</div>}
            {!chat && !isNew && <div className="chips">
              {onlyFrom && <button type="button" aria-pressed="true" onClick={() => setOnlyFrom(null)}>Only from {everyone.find((p) => p.id === onlyFrom)?.name} ×</button>}
              {KINDS.map(({ kind, label }) => <button key={kind} type="button" aria-pressed={kinds.has(kind)} onClick={() => toggleKind(kind)}>{label}</button>)}
            </div>}
            {!chat && !isNew && <div className="views" role="group" aria-label="View">
              {VIEWS.map((v) => <button key={v} type="button" aria-pressed={v === view} title={VIEW_HELP[v]} onClick={() => setView(v)}>{v}</button>)}
            </div>}
            {unseen.length > 0 && !isNew && <button type="button" className="new-agents" onClick={() => openAgent(unseen[0]!)}>{unseen.length} new agent{unseen.length > 1 && 's'}</button>}
            {hasPanel && !isNew && <button type="button" className={openCount > 0 ? 'to-you-button waiting' : 'to-you-button'} aria-pressed={toYou === 'open'} onClick={() => setToYou(toYou === 'open' ? 'closed' : 'open')}>To you ({openCount})</button>}
          </header>
          <Notices connected={connected} warnings={warnings} />{changes}
          {chatView}
          {isNew && <Welcome running={running} places={state.places ?? []} onConnect={openAgent} />}
          {view === 'List' && !isNew && <MessageList key={`${conversation.id} ${filterKey}`} items={shown} target={target} onTargetShown={clearTarget} render={(item) => <Message item={item} repos={repos} />} />}
          {view === 'List' && !isNew && <AtWork people={people.filter(isMember)} />}
          {inWindows && <WindowsView conversations={windows} people={people} items={items} filters={filters} filterKey={filterKey} repos={repos} />}
          {view === 'Lanes' && !isNew && <LanesView key={`${conversation.id} ${filterKey}`} conversationId={conversation.id} conversationName={conversation.name} items={shown} people={people.filter(isMember)} missing={people.filter((p) => !isMember(p))} onShowEveryone={showEveryoneInLanes} repos={repos} />}
        </main>}
        {dialog && <ConversationDialog people={people} canChooseSignal={canJoin(state.signal)} signalIn={conversations.find(hasSignal)?.name ?? null} editing={dialog.editing} onClose={closeDialog} onSaved={afterSave} />}
        {isMeeting && <CandidateDialog projects={state.projects} places={state.places} running={running} people={everyone} usedPhotos={state.usedPhotos} seed={state.seed} succeeds={isMeeting.succeeds} group={isMeeting.group} onClose={closeMeeting} onMet={async ({ id }) => { await reload(); setMetId(id) }} />}
        {showsSignal && state.signal && <SignalDialog signal={state.signal} onClose={closeSignal} />}
        {showsGroups && state.groups && <GroupsDialog groups={state.groups} projects={state.projects} people={everyone} onClose={closeGroups} onSaved={reload} onLiaison={(group) => { closeGroups(); setMeeting({ group }) }} onPerson={(id) => { closeGroups(); setProfileId(id) }} />}
        {showsWorkflows && <WorkflowDialog imports={state.imports} roles={roles} workflows={state.workflows ?? []} projects={[...new Set([...state.projects, ...people.filter((p) => leads(p.role)).map((p) => p.repo)])]} people={people} states={states} onClose={closeWorkflows} onSaved={reload} />}
        {showsRoles && <RoleDialog ai={state.imports?.ai ?? null} canMerge={state.imports !== undefined} places={state.places} rolesDir={state.rolesDir} roles={roles} people={people} onClose={closeRoles} onSaved={reload} />}
        {agent && <AgentDialog key={agent.sessionId} agent={running.find((r) => r.sessionId === agent.sessionId) ?? agent} people={everyone} usedPhotos={state.usedPhotos} seed={state.seed} onClose={closeAgent} onAdded={reload} />}
        {isOnTasks && partner && openChat && <TaskChatPane person={partner} people={people} chats={taskChats}>{chatView}</TaskChatPane>}
        {showsPanel && <ToYouPanel items={forYou} feed={items} asked={askedHere} draft={draft} onDraft={setDraft} onClose={() => { setAsked(null); if (!isOnPage) setToYou('closed') }} onShow={showInList} />}
        {everyone.filter((p) => p.id === sessionsOf).map((p) => <DuplicatesDialog key={p.id} person={p} onClose={closeSessions} />)}
        {replacing && <ReplaceDialog person={replacing} people={people} states={states} onClose={closeReplacing} onSaved={reload} />}
        {profile && <Profile key={profile.id} person={profile} onReplace={state.replacements && (() => setReplacing(profile))} cantWrite={state.mail?.cant[profile.id]} roles={roles} items={items} state={states.find((s) => s.personId === profile.id) ?? { personId: profile.id, status: 'offline', sessions: [] }} onClose={closeProfile} onSaved={reload} onChat={startChat} workflows={state.workflows} onWorkflows={openWorkflows} onOnlyFrom={showOnlyFrom} onSomeoneElse={(console) => openAgent(sessionOf(profile, console))} onSuccessor={!candidates.some((p) => p.succeeds === profile.id) ? () => { setProfileId(null); setMeeting({ succeeds: profile }) } : undefined} />}
      </div>
    </ReadingContext></DirectoryContext></TasksContext>
  )
}
