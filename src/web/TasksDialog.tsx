import { useState } from 'react'
import type { FormEvent } from 'react'
import { needsDecision, requestsIn, waitsFor } from '../shared/requests.ts'
import type { Task, TaskStatus } from '../shared/tasks.ts'
import { leads } from '../shared/workflows.ts'
import type { Person, QueueState, WorkflowState } from '../shared/types.ts'
import { send } from './api.ts'
import { Dropdown } from './Dropdown.tsx'
import { Modal } from './Modal.tsx'
import { RequestPane } from './RequestPane.tsx'

const GROUPS: { status: TaskStatus[]; title: string; about: string }[] = [
  { status: ['needsYou'], title: 'Needs you', about: 'The worker has stopped here. Answer in your conversation, or in its session when it asks for an approval.' },
  { status: ['working'], title: 'In progress', about: '' },
  { status: ['waiting'], title: 'In the queue', about: 'The worker gets the next one when it is free.' },
  { status: ['draft'], title: 'Drafts', about: 'Nobody works on these until you put them into the queue.' },
  { status: ['done'], title: 'Done', about: '' },
]
const STATUS_TEXT: Record<TaskStatus, string> = { draft: 'Draft', waiting: 'In the queue', working: 'In progress', needsYou: 'Needs you', done: 'Done' }
const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))
type Content = Pick<Task, 'repo' | 'title' | 'goal' | 'notIncluded' | 'doneWhen' | 'workflow'>
const contentOf = ({ repo, title, goal, notIncluded, doneWhen, workflow }: Task): Content => ({ repo, title, goal, notIncluded, doneWhen, workflow })

function Editor({ id, first, projects, workflows, onCancel, onSaved }: { id: string | null; first: Content; projects: string[]; workflows: WorkflowState[]; onCancel: () => void; onSaved: (repo: string) => void }) {
  const [task, setTask] = useState(first)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const own = workflows.filter((w) => w.repo === task.repo)
  const save = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      await (id ? send('PUT', `/api/tasks/${encodeURIComponent(id)}`, task) : send('POST', '/api/tasks', task))
      onSaved(task.repo)
    } catch (e) {
      setError(messageOf(e))
      setBusy(false)
    }
  }
  const area = (key: 'goal' | 'notIncluded' | 'doneWhen', label: string, rows: number) => (
    <><label htmlFor={`task-${key}`}>{label}</label><textarea id={`task-${key}`} rows={rows} value={task[key]} onChange={(e) => setTask({ ...task, [key]: e.target.value })} /></>
  )
  return (
    <form className="flow-editor task-editor" onSubmit={(e) => void save(e)}>
      <h2>{id ? 'Edit the task' : 'New task'}</h2>
      <label htmlFor="task-project">Project</label>
      <Dropdown id="task-project" value={task.repo} placeholder="Choose a project" options={projects.map((p) => ({ value: p, label: p }))} onChange={(repo) => setTask({ ...task, repo, workflow: null })} />
      <label htmlFor="task-title">Title</label>
      <input id="task-title" value={task.title} maxLength={120} onChange={(e) => setTask({ ...task, title: e.target.value })} />
      {area('goal', 'What should be reached', 5)}
      {area('notIncluded', 'What isn’t part of it (optional)', 2)}
      {area('doneWhen', 'How to tell that it is finished (optional)', 3)}
      {own.length > 0 && <>
        <label htmlFor="task-workflow">Workflow</label>
        <Dropdown id="task-workflow" value={task.workflow ?? ''} options={[{ value: '', label: 'The project’s default' }, ...own.map((w) => ({ value: w.name, label: w.name }))]} onChange={(w) => setTask({ ...task, workflow: w || null })} />
      </>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button type="button" onClick={onCancel}>Cancel</button>
        <button type="submit" className="primary" disabled={busy || !task.title.trim() || !task.goal.trim() || !projects.includes(task.repo)}>Save</button>
      </div>
    </form>
  )
}

interface TaskProps { task: Task; all: Task[]; isFirst: boolean; author: string | undefined; isKnown: boolean; onEdit: () => void; /** Missing inside the request itself. */ onRequest?: (id: string) => void }

function TaskView({ task, all, isFirst, author, isKnown, onEdit, onRequest }: TaskProps) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const url = `/api/tasks/${encodeURIComponent(task.id)}`
  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await work()
    } catch (e) {
      setError(messageOf(e))
    } finally {
      setBusy(false)
    }
  }
  const act = (what: string) => run(() => {
    const { workflow: _, ...seen } = contentOf(task)
    return send('POST', `${url}/actions`, { do: what, ...(what === 'queue' && { seen }) })
  })
  const { status, request } = task
  const before = (request?.after ?? []).flatMap((id) => all.find((t) => t.id === id) ?? [])
  const waits = waitsFor(task, all)
  const button = (label: string, onClick: () => void, className = 'button') => <button type="button" className={className} disabled={busy} onClick={onClick}>{label}</button>
  const part = (title: string, text: string) => text && <><h4>{title}</h4><p className="task-text">{text}</p></>
  return (
    <div className={`task ${status}`}>
      <details open={status === 'draft' || status === 'needsYou' || needsDecision(task, all)}>
        <summary><b>{task.title}</b> <small>{request && !onRequest && <><b>{task.repo}</b>, {STATUS_TEXT[status]}. </>}{author ? `Written by ${author}` : 'Written by you'}{task.endedAt ? `, finished ${day.format(new Date(task.endedAt))}` : task.startedAt ? `, started ${day.format(new Date(task.startedAt))}` : ''}</small></summary>
        {request && !onRequest && status !== 'done' && before.length > 0 && <p className="role">After {before.map((b) => `“${b.title}”`).join(' and ')}</p>}
        {request?.showFirst && <p className="role">{request.decision !== null ? `You decided: ${request.decision || 'agreed'}` : 'You see the result first, before the next tasks start.'}</p>}
        {task.report && part(status === 'needsYou' ? 'What the worker said last' : 'Result', task.report)}
        {part('Goal', task.goal)}{part('Not included', task.notIncluded)}{part('Done when', task.doneWhen)}
        {task.workflow && part('Workflow', task.workflow)}
      </details>
      {status === 'waiting' && waits && <p className="role">{waits}</p>}
      {request && onRequest && <p className="role">Part of the request <button type="button" className="quiet" onClick={() => onRequest(request.id)}>{request.name}</button></p>}
      <div className="flow-row">
        {status === 'draft' && isKnown && !request && button('Put into the queue', () => void act('queue'), 'primary')}
        {(status === 'draft' || status === 'waiting') && button('Edit', onEdit)}
        {status === 'waiting' && !isFirst && button('Do this next', () => void act('next'))}
        {status === 'waiting' && button('Back to drafts', () => void act('draft'))}
        {(status === 'working' || status === 'needsYou') && button('Mark as done', () => void act('done'))}
        {status === 'done' && button('Copy back to drafts', () => void act('again'))}
        {!(request && !onRequest) && status !== 'working' && status !== 'needsYou' && button('Delete', () => void run(() => send('DELETE', url)), 'quiet')}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  )
}

interface Props { queue: QueueState; projects: string[]; people: Person[]; workflows: WorkflowState[]; onClose: () => void; onSaved: () => Promise<void> }

/** What each project's worker does now, next and later. */
export function TasksDialog({ queue: { tasks, holdUps }, projects, people, workflows, onClose, onSaved }: Props) {
  // A coordinator may have named a project that doesn't exist. Its drafts must not be lost.
  const all = [...new Set([...projects, ...tasks.map((t) => t.repo)])]
  const urgent = (['needsYou', 'draft', 'working', 'waiting'] as const).flatMap((s) => tasks.find((t) => t.status === s) ?? [])[0]
  const deciding = tasks.find((t) => needsDecision(t, tasks))
  const [chosen, setProject] = useState(urgent?.repo ?? projects[0] ?? '')
  const [requestId, setRequestId] = useState<string | null>((deciding ?? urgent)?.request?.id ?? null)
  const requests = requestsIn(tasks)
  const request = requests.find((r) => r.id === requestId)
  const withWorker = people.filter((p) => leads(p.role) && !p.former && !p.candidate).map((p) => p.repo)
  const [editing, setEditing] = useState<{ id: string | null; first: Content } | null>(null)
  const project = all.includes(chosen) ? chosen : all[0] ?? ''
  const own = tasks.filter((t) => t.repo === project)
  const isKnown = projects.includes(project)
  const firstWaiting = own.find((t) => t.status === 'waiting')
  return (
    <Modal label="Tasks" className="dialog role-window flow-window" onClose={onClose}>
      <header>
        <h1>Tasks</h1>
        <p className="role">Each project’s worker gets one task at a time. Only you can start them.</p>
        <button type="button" className="button" onClick={onClose}>Done</button>
      </header>
      <div className="flow-panes">
        <nav className="flow-projects" aria-label="Projects">
          {requests.length > 0 && <h2>Requests</h2>}
          {requests.map((r) => {
            const open = r.tasks.filter((t) => t.status !== 'done').length
            return <button key={r.id} type="button" className="entry" aria-pressed={r === request} onClick={() => { setRequestId(r.id); setEditing(null) }}><span>{r.name}</span>{open > 0 && <span className="badge" title={`${open} open`}>{open}</span>}</button>
          })}
          {requests.length > 0 && <h2>Projects</h2>}
          {all.map((p) => {
            const open = tasks.filter((t) => t.repo === p && t.status !== 'done').length
            return <button key={p} type="button" className="entry" aria-pressed={p === project && !request} onClick={() => { setProject(p); setRequestId(null); setEditing(null) }}><span>{p}</span>{open > 0 && <span className="badge" title={`${open} open`}>{open}</span>}</button>
          })}
          {all.length === 0 && <p className="role">Add an agent first. Its project then appears here.</p>}
        </nav>
        <section className="flow-main" aria-label={request ? 'Tasks of the request' : 'Tasks of the project'}>
          {editing ? <Editor {...editing} projects={projects} workflows={workflows} onCancel={() => setEditing(null)} onSaved={(repo) => { setProject(repo); setEditing(null); void onSaved() }} /> : request ? <RequestPane key={request.id} request={request} all={tasks} projects={projects} withWorker={withWorker} onGone={() => setRequestId(null)}>{(t) => <TaskView task={t} all={tasks} isFirst author={people.find((p) => p.id === t.author)?.name} isKnown={projects.includes(t.repo)} onEdit={() => setEditing({ id: t.id, first: contentOf(t) })} />}</RequestPane> : project && <>
            <div className="flow-title">
              <h2>{project}</h2>
              {isKnown && <button type="button" className="button" onClick={() => setEditing({ id: null, first: { repo: project, title: '', goal: '', notIncluded: '', doneWhen: '', workflow: null } })}>New task</button>}
            </div>
            {!isKnown && <p className="hint">EverTower knows no project with this name. Click Edit at a task, and choose the right one.</p>}
            {own.length === 0 && <p className="hint">No tasks yet. Write one here, or talk with a coordinator, who writes them for you.</p>}
            {GROUPS.map(({ status, title, about }) => {
              const found = own.filter((t) => status.includes(t.status))
              const shown = title === 'Done' ? found.toSorted((a, b) => b.endedAt!.localeCompare(a.endedAt!)) : found
              return found.length > 0 && (
                <section key={title} className="task-group" aria-label={title}>
                  <h3>{title} ({found.length})</h3>
                  {about && <p className="role">{about}</p>}
                  {title === 'In the queue' && holdUps[project] && <p className="role" role="status">Waiting: {holdUps[project]}</p>}
                  <ul>{shown.map((t) => <li key={t.id}><TaskView task={t} all={tasks} onRequest={setRequestId} isFirst={t === firstWaiting} author={people.find((p) => p.id === t.author)?.name} isKnown={isKnown} onEdit={() => setEditing({ id: t.id, first: contentOf(t) })} /></li>)}</ul>
                </section>
              )
            })}
          </>}
        </section>
      </div>
    </Modal>
  )
}
