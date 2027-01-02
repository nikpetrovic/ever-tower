import { currentStep } from '../shared/steps.ts'
import type { Progress } from '../shared/steps.ts'
import { isPaused } from '../shared/tasks.ts'
import type { Task } from '../shared/tasks.ts'
import { Bar, shownPercent } from './TaskProgress.tsx'
import { Fragment, useContext, useId, useState } from 'react'
import { jobOf } from '../shared/profile.ts'
import type { ReactNode } from 'react'
import { isChat } from '../shared/chat.ts'
import { hasSignal, SIGNAL_NAME } from '../shared/signal.ts'
import { TOOL_NAMES } from '../shared/tools.ts'
import type { MailState } from '../shared/letter.ts'
import type { Conversation, Person, Place, RunningAgent } from '../shared/types.ts'
import { needsSetup } from './Places.tsx'
import { ChatButton } from './ChatButton.tsx'
import { Logo } from './Logo.tsx'
import { mailNote } from './MailSwitch.tsx'
import { StatusTag } from './Consoles.tsx'
import { ManySessions } from './Duplicates.tsx'
import { Lost, RoleOff } from './Obstacle.tsx'
import { RoleChanged } from './RoleChange.tsx'
import { hasPhone, phoneNow, PhoneSwitch } from './PhoneTiming.tsx'
import { SIGNAL_TEXT } from './signal.tsx'
import { SignalFace } from './SignalFace.tsx'
import { useStatusChanges } from './useStatusChanges.ts'
import { describing, DirectoryContext, Face, Reincarnated, useActivity } from './people.tsx'

interface Props {
  conversations: Conversation[]; /** New messages per conversation id. */ unread: Record<string, number>; people: Person[]; candidates: Person[]; onMeet: () => void; running: RunningAgent[]; current: string
  onChoose: (id: string) => void; onNew: () => void; onClosed: (c: Conversation, closed: boolean) => Promise<void>; onPerson: (id: string) => void; onChat: (person: Person) => Promise<void>; onAgent: (agent: RunningAgent) => void; onRoles: () => void; onWorkflows: () => void; onTrash: () => void; isOnTrash?: boolean; /** Missing without tasks. */ onGroups?: (() => void) | undefined; /** Missing when there is no queue. */ isOnTasks?: boolean; onTasks?: ((task?: Task) => void) | undefined; /** What the workers have at the moment. */ atWork?: { task: Task; progress: Progress | undefined }[]; /** Tasks that wait for the user. */ tasksForYou?: number; mail?: MailState | undefined; onSignal: () => void; places?: Place[] | undefined; isOnSettings?: boolean; onSettings: () => void
}

/** What someone works on, or else their role, as at the top of the lanes. Always one line. */
function About({ person }: { person: Person }) {
  const { status, sessions } = useActivity(person.id)
  const text = (status === 'working' && describing(person, sessions).join(', ')) || jobOf(person)
  return <small className="about" title={text}>{text}</small>
}

/** Always there, so that nothing below moves when someone starts to work. */
function StatusLine({ person }: { person: Person }) {
  const { status } = useActivity(person.id)
  const changes = useStatusChanges(status, person.id)
  return <span className="status-line"><StatusTag status={status} changes={changes} /></span>
}

const Badge = ({ count = 0 }: { count?: number }) => count > 0 && <>{' '}<span className="badge" title={`${count} new`}>{count}</span></>

/** A part of the menu with its own heading. */
function Part({ title, children }: { title: string; children: ReactNode }) {
  const id = useId()
  return <section aria-labelledby={id}><h2 id={id}>{title}</h2>{children}</section>
}

type ChatsProps = Pick<Props, 'unread' | 'people' | 'current' | 'onChoose' | 'onNew' | 'onClosed'> & { chats: Conversation[] }

function Chats({ chats, unread, people, current, onChoose, onNew, onClosed }: ChatsProps) {
  const [showsClosed, setShowsClosed] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const change = async (c: Conversation, closed: boolean) => {
    try {
      setError(null)
      await onClosed(c, closed)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  const closed = chats.filter((c) => c.closed)
  const label = (c: Conversation) => (
    <>
      <span className="members">{hasSignal(c) && <SignalFace size={26} />}{people.filter((p) => c.members.includes(p.id)).slice(0, hasSignal(c) ? 1 : 2).map((p) => <Face key={p.id} person={p} size={26} />)}</span>
      <span>{c.name}</span><Badge count={unread[c.id]} />
    </>
  )
  return (
    <Part title="Your conversations">
      {chats.filter((c) => !c.closed).map((c) => (
        <div key={c.id} className="closable">
          <button type="button" className="entry" aria-current={c.id === current || undefined} onClick={() => onChoose(c.id)}>{label(c)}</button>
          <button type="button" className="close-entry" aria-label={`Close ${c.name}`} title="Close. You find it under “Closed” again." onClick={() => void change(c, true)}>×</button>
        </div>
      ))}
      <button type="button" className="entry new" onClick={onNew}>+ New conversation</button>
      {closed.length > 0 && (
        <button type="button" className="entry quiet-entry" aria-expanded={showsClosed} onClick={() => setShowsClosed(!showsClosed)}>
          Closed ({closed.length})<Badge count={closed.reduce((sum, c) => sum + (unread[c.id] ?? 0), 0)} />
        </button>
      )}
      {showsClosed && closed.map((c) => (
        <button key={c.id} type="button" className="entry quiet-entry" aria-label={`Open ${c.name} again`} title="Open again" onClick={() => void change(c, false)}>{label(c)}</button>
      ))}
      {error && <p className="error" role="alert">{error}</p>}
    </Part>
  )
}

export function Sidebar({ conversations, unread, people, candidates, onMeet, running, current, onChoose, onNew, onClosed, onPerson, onChat, onAgent, onRoles, onWorkflows, onTrash, isOnTrash = false, onGroups, onTasks, isOnTasks = false, atWork = [], tasksForYou, mail, onSignal, places, isOnSettings = false, onSettings }: Props) {
  const { states, signal } = useContext(DirectoryContext)
  const isWith = (p: Person) => (c: Conversation) => isChat(c) && c.members.includes(p.id)
  const readyMade = (c: Conversation) => (
    <button key={c.id} type="button" className="entry" aria-current={c.id === current || undefined} onClick={() => onChoose(c.id)}>{c.name}<Badge count={unread[c.id]} /></button>
  )
  const waiting = (places ?? []).filter(needsSetup)
  /** What needs the user in the settings. */
  const notes = [waiting.length > 0 && `${waiting.map((p) => TOOL_NAMES[p.tool]).join(' and ')}: setup needed`, mail && mailNote(mail)].filter((n) => typeof n === 'string')
  const groups = conversations.filter((c) => c.members !== 'all' && !isChat(c))
  return (
    <aside className="sidebar">
      <Logo />
      <nav aria-label="Menu">
        {conversations.filter((c) => c.members === 'all').map(readyMade)}
        {onTasks && (
          <>
            <button type="button" className="entry" aria-current={isOnTasks || undefined} onClick={() => onTasks()}>Tasks<Badge count={tasksForYou} /></button>
            {atWork.map(({ task, progress }) => {
              const percent = shownPercent(task, progress)
              const now = progress && currentStep(progress.steps)
              return (
                <button key={task.id} type="button" className={`entry running-task ${task.status}`} onClick={() => onTasks(task)}>
                  <span className="running-head"><b>{task.repo}</b><span>{task.status === 'needsYou' ? 'Needs you' : isPaused(task) ? 'Paused' : percent === null ? 'Working' : `${percent}%`}</span></span>
                  <Bar percent={percent} label={`${task.repo}: ${task.title}`} tone={task.status === 'needsYou' ? 'needsYou' : 'working'} />
                  <small>{task.status === 'working' && now ? now.text : task.title}</small>
                </button>
              )
            })}
          </>
        )}
        <Chats chats={conversations.filter((c) => isChat(c) && !candidates.some((p) => isWith(p)(c)))} {...{ unread, people, current, onChoose, onNew, onClosed }} />
        <Part title="Agents">
          {people.length === 0 && <p className="hint">Nobody yet</p>}
          {people.map((p) => (
            <div key={p.id}>
              <div className="agent">
                <button type="button" className="entry" onClick={() => onPerson(p.id)}>
                  <Face person={p} size={34} />
                  <span>{p.name}<About person={p} /><Reincarnated person={p} />{states.some((s) => s.personId === p.id && s.lost) && <Lost />}{states.some((s) => s.personId === p.id && s.roleProblem) && <RoleOff />}{states.some((s) => s.personId === p.id && s.roleUpdate && !s.roleProblem) && <RoleChanged />}<StatusLine person={p} /></span>
                </button>
                <ChatButton person={p} onChat={onChat} isSmall />
              </div>
              <ManySessions person={p} />
            </div>
          ))}
          {signal && ['on', 'down', 'changed'].includes(signal.status) && (
            <><button type="button" className="entry" onClick={onSignal}>
              <SignalFace size={34} />
              <span>{SIGNAL_NAME}<small>Your phone</small>{signal.status === 'on' && signal.timing && <small>{phoneNow(signal.timing)}</small>}{signal.status !== 'on' && <span className="status">{SIGNAL_TEXT[signal.status]}</span>}</span>
            </button>
            {hasPhone(signal) && <PhoneSwitch timing={signal.timing} />}</>
          )}
        </Part>
        {(groups.length > 0 || onGroups) && <Part title="Teams and groups">{groups.map(readyMade)}{onGroups && <button type="button" className="entry" onClick={onGroups}>Connected projects</button>}</Part>}
      </nav>
      {(
        <Part title="Candidates">
          {candidates.map((p) => {
            const chat = conversations.find(isWith(p))
            return chat && (
              <button key={p.id} type="button" className="entry" aria-current={chat.id === current || undefined} onClick={() => onChoose(chat.id)}>
                <Face person={p} size={34} />
                <span>{p.name}<About person={p} /><StatusLine person={p} /></span><Badge count={unread[chat.id]} />
              </button>
            )
          })}
          <button type="button" className="entry new" onClick={onMeet}>+ New candidate</button>
        </Part>
      )}
      {running.length > 0 && (
        <Part title="Also running">
          {running.map((r) => (
            <button key={r.sessionId} type="button" className="entry" onClick={() => onAgent(r)}>
              <span className="face stranger" style={{ width: 34, height: 34 }} aria-hidden="true">+</span>
              <span>{r.name}<small>{r.project}{r.tool && ` (${TOOL_NAMES[r.tool]})`}</small><span className="status-line"><StatusTag status={r.status} /></span></span>
            </button>
          ))}
        </Part>
      )}
      <Part title="Setup">
        <button type="button" className="entry" onClick={onRoles}>Roles</button>
        <button type="button" className="entry" onClick={onWorkflows}>Workflows</button>
        <button type="button" className="entry" aria-current={isOnTrash || undefined} onClick={onTrash}>Trash</button>
        <button type="button" className="entry" aria-current={isOnSettings || undefined} onClick={onSettings}><span>Settings{notes.map((n) => <Fragment key={n}>{' '}<small>{n}</small></Fragment>)}</span></button>
      </Part>
      <Part title="Help"><a className="entry" href="/guide/index.html" target="_blank" title="Opens in a new tab">Installation guide</a></Part>
    </aside>
  )
}
