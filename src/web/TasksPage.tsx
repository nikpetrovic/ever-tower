import { useContext, useEffect, useRef, useState } from 'react'
import { needsDecision, requestsIn } from '../shared/requests.ts'
import { isPaused, queueKey } from '../shared/tasks.ts'
import type { Task } from '../shared/tasks.ts'
import { isLead, ONLY_INFORMATION } from '../shared/lead.ts'
import type { Item, Person, QueueState, WorkflowState } from '../shared/types.ts'
import { forUser } from '../shared/waiting.ts'
import { waitsOf } from '../shared/waits.ts'
import type { WaitTarget } from '../shared/waits.ts'
import { leads } from '../shared/workflows.ts'
import { Bubble, ChatButton } from './ChatButton.tsx'
import { Decision } from './Decision.tsx'
import { DirectoryContext } from './people.tsx'
import { ProjectLane } from './ProjectLane.tsx'
import { RequestPane } from './RequestPane.tsx'
import { TaskAnswer } from './TaskAnswer.tsx'
import { contentOf, emptyTask, TaskEditor } from './TaskEditor.tsx'
import type { Content } from './TaskEditor.tsx'
import type { TaskChats } from './TaskChatPane.tsx'
import { TaskView } from './TaskView.tsx'
import type { TasksPlace } from './usePage.ts'
import { Waits } from './Waits.tsx'

const MINUTE = 60_000
/** Where a draft for the worker begins. The user says what should become of it. */
const fromReport = ({ title, repo, file, report }: Task): Content => ({ ...emptyTask(repo), goal: `The research “${title}” is done.${file ? ` Read its report first: ${file}` : ''}\n${ONLY_INFORMATION}${file ? '' : `\n\n${(report ?? '').split('\n').map((l) => `> ${l}`).join('\n')}`}\n\nWhat should be built from it: ` })

interface Props { place: TasksPlace; onPlace: (place: TasksPlace) => void; queue: QueueState; projects: string[]; people: Person[]; workflows: WorkflowState[]; items: Item[]; onSaved: () => Promise<void>; onShow: (itemId: string) => void; onMeet: () => void; chats?: TaskChats }

/** A lane for each project: what its worker does now, next and later, and who waits for whom. */
export function TasksPage({ place, onPlace, queue: { tasks, holdUps, progress = {} }, projects, people, workflows, items, onSaved, onShow, onMeet, chats }: Props) {
  const [editing, setEditing] = useState<{ id: string | null; first: Content } | null>(null)
  const page = useRef<HTMLDivElement>(null)
  // On a narrow screen, the menu is above it.
  useEffect(() => { page.current?.scrollIntoView?.({ block: 'start' }) }, [])
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), MINUTE)
    return () => clearInterval(timer)
  }, [])
  // A coordinator may have named a project that doesn't exist. Its drafts must not be lost.
  const all = [...new Set([...projects, ...tasks.map((t) => t.repo)])]
  const requests = requestsIn(tasks)
  const request = requests.find((r) => r.id === place.request)
  /** Those with a queue. */
  const doers = people.filter((p) => leads(p.role) && !p.former && !p.candidate)
  // Another place than the one where the user began to write.
  const go = (next: TasksPlace) => { setEditing(null); onPlace(next) }
  const { states, showSessions } = useContext(DirectoryContext)
  /** Counts the jumps, so that a second one to the same place scrolls again. */
  const [jump, setJump] = useState(0)
  useEffect(() => {
    if (jump > 0) page.current?.querySelector(place.task ? '[aria-label="The chosen task"]' : '.project-lane.open')?.scrollIntoView?.({ block: 'start' })
    // Only after a jump, not whenever the user opens something.
  }, [jump])
  const jumpTo = (next: TasksPlace) => { go(next); setJump((n) => n + 1) }
  const goTo = (target: WaitTarget) => ('item' in target ? onShow(target.item) : 'sessionsOf' in target ? showSessions?.(target.sessionsOf) : jumpTo(target))
  const view = (task: Task, isInRequest: boolean) => {
    const worker = doers.find((p) => p.repo === task.repo && isLead(p.role) === Boolean(task.lead))
    return (
      <>
        <TaskView key={task.id} task={task} all={tasks} progress={progress[task.id]} worker={worker} author={people.find((p) => p.id === task.author)?.name}
          isFirst={isInRequest || task === tasks.find((t) => queueKey(t) === queueKey(task) && t.status === 'waiting')} isKnown={projects.includes(task.repo)}
          answer={worker && <TaskAnswer worker={worker} items={items} since={task.startedAt} until={task.endedAt} state={task.status === 'done' ? 'done' : task.status === 'needsYou' ? 'asks' : isPaused(task) ? 'paused' : 'works'} />}
          onEdit={() => setEditing({ id: task.id, first: contentOf(task) })} onDraft={() => setEditing({ id: null, first: fromReport(task) })} {...(!isInRequest && { onRequest: (id: string) => go({ request: id }) })} />
        {needsDecision(task, tasks) && <Decision key={`decision ${task.id}`} task={task} all={tasks} items={items} worker={worker} />}
      </>
    )
  }
  /** Whom the button of the page means: the worker of the open project, or the last one. */
  const partner = doers.find((p) => p.repo === place.project && !isLead(p.role)) ?? people.find((p) => p.id === chats?.last && !p.former && !p.candidate) ?? doers[0]
  const count = (status: Task['status']) => tasks.filter((t) => t.status === status).length
  const yours = forUser(tasks, tasks).length
  return (
    <div className="tasks-page" ref={page}>
      <header className="tasks-head">
        <div>
          <h1>Tasks</h1>
          <p className="role">The worker of a project gets one task at a time, and so does its research lead, if there is one. Only you can start them.</p>
        </div>
        <dl>
          <div className={yours > 0 ? 'needs-you' : undefined}><dt>Needs you</dt><dd>{yours}</dd></div>
          <div><dt>In progress</dt><dd>{count('working')}</dd></div>
          <div><dt>In the queue</dt><dd>{count('waiting')}</dd></div>
          <div><dt>Drafts</dt><dd>{count('draft')}</dd></div>
          {count('onHold') > 0 && <div><dt>On hold</dt><dd>{count('onHold')}</dd></div>}
        </dl>
        {chats?.isOpen && <button type="button" className="button page-chat" aria-pressed="true" onClick={chats.close}><Bubble size={18} />Chat</button>}
        {chats && !chats.isOpen && partner && <ChatButton person={partner} onChat={chats.here} as="page" />}
        {!editing && projects.length > 0 && <button type="button" className="primary" onClick={() => setEditing({ id: null, first: emptyTask(place.project && projects.includes(place.project) ? place.project : projects[0]!) })}>New task</button>}
      </header>
      {!editing && <Waits waits={waitsOf({ tasks, holdUps, people, states, items, now })} onGo={goTo} />}
      {requests.length > 0 && !editing && (
        <nav className="request-chips" aria-label="Requests">
          <button type="button" aria-pressed={!request} onClick={() => go({})}>All projects</button>
          {requests.map((r) => <button key={r.id} type="button" aria-pressed={r === request} onClick={() => go({ request: r.id })}>{r.name} <small>{r.tasks.some((t) => t.status === 'onHold') ? 'On hold' : `${r.tasks.filter((t) => t.status === 'done').length} of ${r.tasks.length} done`}</small></button>)}
        </nav>
      )}
      {editing ? (
        <section className="tasks-panel" aria-label="Write a task">
          <TaskEditor key={editing.id ?? `new ${editing.first.goal}`} {...editing} projects={projects} people={doers} workflows={workflows} onCancel={() => setEditing(null)} onSaved={(repo) => { go(request ? { request: request.id } : { project: repo, ...(editing.id && { task: editing.id }) }); void onSaved() }} />
        </section>
      ) : (
        <>
          {request && (
            <section className="tasks-panel" aria-label="Tasks of the request">
              <RequestPane key={request.id} request={request} all={tasks} progress={progress} projects={projects} withWorker={doers.map((p) => queueKey({ repo: p.repo, lead: isLead(p.role) }))} onGone={() => go({})}>{(t) => view(t, true)}</RequestPane>
            </section>
          )}
          {all.length === 0 && <p className="hint">Add an agent first. Its project then appears here.</p>}
          <div className="project-lanes">
            {all.map((p) => (
              <ProjectLane key={p} project={p} isOpen={!request && p === place.project} own={tasks.filter((t) => t.repo === p)} all={tasks} progress={progress} holdUps={[false, true].flatMap((lead) => holdUps[queueKey({ repo: p, lead })] ?? [])} people={people} workflows={workflows} items={items} now={now}
                taskId={place.task} request={request?.tasks ?? null} onNew={projects.includes(p) ? () => setEditing({ id: null, first: emptyTask(p) }) : null}
                onOpen={(task) => go({ project: p, ...(task && { task }) })} onClose={() => go({})} onShow={onShow} onPlace={jumpTo} onMeet={onMeet} chats={chats}>{(t) => view(t, false)}</ProjectLane>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
