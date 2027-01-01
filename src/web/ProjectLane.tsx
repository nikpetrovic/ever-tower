import { useContext, useState } from 'react'
import type { ReactNode } from 'react'
import { ManySessions } from './Duplicates.tsx'
import { STATUS_TEXT as ACTIVITY_TEXT } from '../shared/profile.ts'
import type { HoldUp } from '../shared/holdUps.ts'
import { needsDecision } from '../shared/requests.ts'
import { currentStep, doneOf } from '../shared/steps.ts'
import type { Progress } from '../shared/steps.ts'
import { statusText } from '../shared/tasks.ts'
import type { Task, TaskStatus } from '../shared/tasks.ts'
import type { Item, Party, Person, WorkflowState } from '../shared/types.ts'
import { agoText, forUser, heldBack, isInside, sinceWhen, talksWithOutside, withoutAnswer } from '../shared/waiting.ts'
import type { Talk } from '../shared/waiting.ts'
import { isLead } from '../shared/lead.ts'
import { leads } from '../shared/workflows.ts'
import { activityOf, DirectoryContext, Face, PersonButton } from './people.tsx'
import { QueueHold } from './QueueHold.tsx'
import { ChatLinks } from './TaskChatPane.tsx'
import type { TaskChats } from './TaskChatPane.tsx'
import { Bar, shownPercent } from './TaskProgress.tsx'
import type { TasksPlace } from './usePage.ts'

const COLUMNS: { title: string; status: TaskStatus[]; about: string }[] = [
  { title: 'Drafts', status: ['draft'], about: 'Wait for you to start them' },
  { title: 'In the queue', status: ['waiting'], about: 'Start one after another' },
  { title: 'In progress', status: ['working', 'needsYou'], about: '' },
  { title: 'Done', status: ['done'], about: '' },
]
/** Below the others, and only when there is something. */
const ON_HOLD: (typeof COLUMNS)[number] = { title: 'On hold', status: ['onHold'], about: 'Rest until you bring them back' }
const DONE_AT_FIRST = 5
const MESSAGES_AT_FIRST = 6
const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' })

const Chevron = () => <svg className="chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg>
const Arrow = ({ direction }: { direction: Talk['direction'] }) => <svg className="sign-arrow" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={direction === 'out' ? 'M4 12h15m-6-6 6 6-6 6' : 'M20 12H5m6-6-6 6 6 6'} /></svg>

function useNames() {
  const { everyone } = useContext(DirectoryContext)
  return (party: Party): string => {
    if (party.type === 'outside') return party.name
    const person = party.type === 'person' ? everyone.find((p) => p.id === party.personId) : undefined
    return person ? `${person.name}${person.covers ? '' : ` (${person.repo})`}` : 'Someone'
  }
}

interface Actions { onOpen: (task?: string) => void; onClose: () => void; /** Goes to a message in the list. */ onShow: (itemId: string) => void; onPlace: (place: TasksPlace) => void; onMeet: () => void }
interface Props extends Actions {
  project: string; isOpen: boolean; own: Task[]; all: Task[]; progress: Record<string, Progress>; /** Of the worker's queue and of the lead's. */ holdUps: HoldUp[]; people: Person[]; workflows: WorkflowState[]; items: Item[]; now: number
  /** The chosen task. */ taskId: string | undefined
  /** The tasks of the chosen request, in their order. */ request: Task[] | null
  onNew: (() => void) | null
  chats: TaskChats | undefined
  children: (task: Task) => ReactNode
}

/** Who waits for whom. They say what has happened, because nobody can see whether an answer is expected. */
function Signs({ own, all, talks, now, isOpen, onOpen, onShow, onPlace }: Pick<Props, 'own' | 'all' | 'now' | 'isOpen' | 'onOpen' | 'onShow' | 'onPlace'> & { talks: Talk[] }) {
  const nameOf = useNames()
  // The list at the top of the page has it already.
  const held = isOpen ? heldBack(own, all) : null
  const yours = forUser(own, all)
  const unanswered = withoutAnswer(talks)
  if (yours.length === 0 && unanswered.length === 0 && !held) return null
  return (
    <ul className="signs" aria-label="Who waits for whom">
      {yours.map((t) => <li key={t.id}><button type="button" className="sign you" onClick={() => onOpen(t.id)}>{t.status === 'needsYou' ? 'Needs you' : 'Your decision'}: {t.title}</button></li>)}
      {unanswered.map(({ item, direction, outside }) => (
        <li key={item.id}><button type="button" className={`sign ${direction}`} title="Show the message" onClick={() => onShow(item.id)}>
          <Arrow direction={direction} />{direction === 'out' ? `Asked ${nameOf(outside)}, ${agoText(item.at, now)}` : `${nameOf(outside)} wrote ${agoText(item.at, now)}, no answer yet`}
        </button></li>
      ))}
      {held && <li><button type="button" className="sign after" title="Go to what it waits for" onClick={() => { const at = held.before ?? held.task; onPlace({ project: at.repo, task: at.id }) }}>{held.why}</button></li>}
    </ul>
  )
}

/** What happens in the project now, in a closed lane. */
function Now({ own, all, progress, isKnown }: { own: Task[]; all: Task[]; progress: Record<string, Progress>; isKnown: boolean }) {
  const task = own.find((t) => t.status === 'needsYou') ?? own.find((t) => t.status === 'working')
  if (!task) {
    const next = own.find((t) => t.status === 'waiting')
    const drafts = own.filter((t) => t.status === 'draft').length
    return <p className="lane-now role">{!isKnown ? 'EverTower knows no project with this name.' : next ? <>Next: <b>{next.title}</b></> : drafts > 0 ? `Nothing in the queue. ${drafts === 1 ? '1 draft waits' : `${drafts} drafts wait`} for you.` : 'Free, nothing in the queue.'}</p>
  }
  const known = progress[task.id]
  const percent = shownPercent(task, known)
  const step = known && currentStep(known.steps)
  const next = own.find((t) => t.status === 'waiting' && !heldBack([t], all))
  return (
    <div className="lane-now">
      <div className="lane-task"><b>{task.title}</b><span className={`pill ${task.status}`}>{statusText(task)}{percent !== null && ` ${percent}%`}</span></div>
      <Bar percent={percent} label={`In short: “${task.title}”`} tone={task.status === 'needsYou' ? 'needsYou' : 'working'} />
      <small>{known ? `${doneOf(known.steps)} of ${known.steps.length} steps done${step ? `. Now: ${step.text}` : ''}` : 'No steps written down yet'}{next && `. Next task: ${next.title}`}</small>
    </div>
  )
}

function Card({ task, all, progress, isChosen, onChoose }: { task: Task; all: Task[]; progress: Progress | undefined; isChosen: boolean; onChoose: () => void }) {
  const percent = shownPercent(task, progress)
  const isOn = task.status === 'working' || task.status === 'needsYou'
  const decides = needsDecision(task, all)
  return (
    <button type="button" className={`board-card ${decides ? 'needsYou' : task.status}`} aria-pressed={isChosen} onClick={onChoose}>
      <b>{task.title}</b>
      {task.lead && <small className="for-lead">Research</small>}
      {task.request && <small>{task.request.name}</small>}
      {(isOn || decides) && <span className={`pill ${decides ? 'needsYou' : task.status}`}>{decides ? 'Your decision' : statusText(task)}{isOn && percent !== null && ` ${percent}%`}</span>}
      {isOn && <Bar percent={percent} label={`On the board: “${task.title}”`} tone={task.status === 'needsYou' ? 'needsYou' : 'working'} />}
    </button>
  )
}

function Participants({ project, people, workflow, chats }: { chats: TaskChats | undefined; project: string; people: Person[]; workflow: WorkflowState | undefined }) {
  const { states } = useContext(DirectoryContext)
  const there = people.filter((p) => !p.former && !p.candidate && (isInside(p, project) || p.covers?.includes(project))).toSorted((a, b) => Number(leads(b.role)) - Number(leads(a.role)))
  const helpers = [...new Set((workflow?.steps ?? []).filter((s) => !leads(s.role)).map((s) => s.role))]
  return (
    <section aria-label="Participants">
      <h3>Participants</h3>
      {there.length === 0 && <p className="hint">Nobody works here yet.</p>}
      <ul className="participants">
        {there.map((p) => <li key={p.id}><PersonButton person={p} size={36} /><span><b>{p.name}</b><ManySessions person={p} /><small>{p.role}{p.covers && `, for ${p.covers.length === 1 ? 'this project' : `${p.covers.length} projects`}`}. {ACTIVITY_TEXT[activityOf(p.id, states).status]}</small>{chats && <ChatLinks person={p} chats={chats} />}</span></li>)}
      </ul>
      {helpers.length > 0 && <p className="role">The {workflow?.lead ? 'research lead' : 'worker'} starts these helpers itself: {new Intl.ListFormat('en').format(helpers)}.</p>}
    </section>
  )
}

function Outside({ talks, onShow }: { talks: Talk[]; onShow: Actions['onShow'] }) {
  const [showsAll, setShowsAll] = useState(false)
  const nameOf = useNames()
  const latest = talks.toReversed()
  const shown = showsAll ? latest : latest.slice(0, MESSAGES_AT_FIRST)
  return (
    <section aria-label="Messages with agents outside">
      <h3>With agents outside</h3>
      {talks.length === 0 && <p className="hint">No messages since the task began, or in the last two hours.</p>}
      <ul className="outside-talks">
        {shown.map(({ item, direction, inside, outside }) => (
          <li key={item.id}><button type="button" title="Show the message" onClick={() => onShow(item.id)}>
            <small>{time.format(new Date(item.at))}, {direction === 'out' ? `${inside.name} to ${nameOf(outside)}` : `${nameOf(outside)} to ${inside.name}`}</small>
            <span>{item.summary ?? item.text}</span>
          </button></li>
        ))}
      </ul>
      {latest.length > shown.length && <button type="button" className="quiet" onClick={() => setShowsAll(true)}>Show all {latest.length}</button>}
    </section>
  )
}

/** One project: closed it says what happens now, open it shows everything. */
export function ProjectLane({ project, isOpen, own, all, progress, holdUps, people, workflows, items, now, taskId, request, onNew, onOpen, onClose, onShow, onPlace, onMeet, chats, children }: Props) {
  const [showsAllDone, setShowsAllDone] = useState(false)
  const worker = people.find((p) => leads(p.role) && !isLead(p.role) && p.repo === project && !p.former && !p.candidate)
  const lead = people.find((p) => isLead(p.role) && p.repo === project && !p.former && !p.candidate)
  const research = own.filter((t) => t.lead)
  const talks = talksWithOutside(project, people, items, sinceWhen(own, now))
  const chosen = own.find((t) => t.id === taskId) ?? forUser(own, all)[0] ?? (['working', 'draft', 'waiting', 'onHold'] as const).flatMap((s) => own.find((t) => t.status === s) ?? [])[0]
  const places = (request ?? []).flatMap((t, i) => (t.repo === project ? [{ task: t, place: i + 1 }] : []))
  const isFaded = request !== null && places.length === 0
  const workflow = workflows.find((w) => w.repo === project && Boolean(w.lead) === Boolean(chosen?.lead) && (chosen?.workflow ? w.name === chosen.workflow : w.isDefault))
  const needsYou = forUser(own, all).length > 0
  return (
    <section className={`project-lane ${isOpen ? 'open' : ''} ${needsYou ? 'needs-you' : ''} ${isFaded ? 'faded' : ''}`} aria-label={project}>
      <header>
        <button type="button" className="lane-toggle" aria-expanded={isOpen} onClick={() => (isOpen ? onClose() : onOpen())}>
          <Chevron />{worker && <Face person={worker} size={40} />}
          <span><h2>{project}</h2><small>{worker ? worker.name : 'No worker yet'}</small></span>
        </button>
        {!isOpen && <Now own={own.filter((t) => !t.lead)} all={all} progress={progress} isKnown={onNew !== null} />}
        {isOpen && onNew && <button type="button" className="button" onClick={onNew}>New task</button>}
        {chats && worker && <ChatLinks person={worker} chats={chats} />}
      </header>
      {!isOpen && (lead || research.some((t) => t.status !== 'done')) && (
        <div className="lane-second" role="group" aria-label={lead ? `${lead.name}, research lead` : 'No research lead'}>
          <span>{lead && <Face person={lead} size={40} />}<small><b>{lead?.name ?? 'No research lead'}</b>{lead && 'Research lead'}</small></span>
          <Now own={research} all={all} progress={progress} isKnown={onNew !== null} />
          {chats && lead && <ChatLinks person={lead} chats={chats} />}
        </div>
      )}
      {places.length > 0 && <p className="lane-parts">{places.map(({ task, place }) => <button key={task.id} type="button" onClick={() => onOpen(task.id)}><i>{place}</i>{task.title}</button>)}</p>}
      <Signs {...{ own, all, talks, now, isOpen, onOpen, onShow, onPlace }} />
      {holdUps.filter(({ kind }) => isOpen || kind === 'task' || kind === 'busy').map((holdUp, i) => <QueueHold key={holdUp.personId ?? i} {...{ holdUp, items, people, onMeet }} />)}
      {isOpen && (
        <div className="lane-body">
          {!onNew && <p className="hint">EverTower knows no project with this name. Choose a task, click Edit, and pick the right one.</p>}
          {own.length === 0 && <p className="hint">No tasks yet. Write one here, or talk with a coordinator, who writes them for you.</p>}
          {own.length > 0 && (
            <div className="board">
              {[...COLUMNS, ...(own.some((t) => t.status === 'onHold') ? [ON_HOLD] : [])].map(({ title, status, about }) => {
                const found = own.filter((t) => status.includes(t.status))
                const sorted = title === 'Done' ? found.toSorted((a, b) => (b.endedAt ?? '').localeCompare(a.endedAt ?? '')) : found
                const shown = title === 'Done' && !showsAllDone ? sorted.slice(0, DONE_AT_FIRST) : sorted
                return (
                  <section key={title} aria-label={title} className={title === ON_HOLD.title ? 'on-hold-tasks' : undefined}>
                    <h3>{title} <span>{found.length}</span></h3>
                    {about && <small>{about}</small>}
                    <ul>{shown.map((t) => <li key={t.id}><Card task={t} all={all} progress={progress[t.id]} isChosen={t === chosen} onChoose={() => onOpen(t.id)} /></li>)}</ul>
                    {sorted.length > shown.length && <button type="button" className="quiet" onClick={() => setShowsAllDone(true)}>Show all {sorted.length}</button>}
                  </section>
                )
              })}
            </div>
          )}
          <div className="lane-details">
            {chosen && <section aria-label="The chosen task">{children(chosen)}</section>}
            <aside><Participants project={project} people={people} workflow={workflow} chats={chats} /><Outside talks={talks} onShow={onShow} /></aside>
          </div>
        </div>
      )}
    </section>
  )
}
