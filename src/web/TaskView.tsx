import { useState } from 'react'
import type { ReactNode } from 'react'
import { backLabel, needsDecision, waitsFor } from '../shared/requests.ts'
import type { Progress } from '../shared/steps.ts'
import { isPaused, statusText } from '../shared/tasks.ts'
import type { Task } from '../shared/tasks.ts'
import type { Person } from '../shared/types.ts'
import { send } from './api.ts'
import { neededBlocks, withoutNeeded } from '../shared/needed.ts'
import { HeldBy } from './HeldBy.tsx'
import { MessageText } from './MessageText.tsx'
import { Face } from './people.tsx'
import { contentOf } from './TaskEditor.tsx'
import { StepBoxes, TaskProgress } from './TaskProgress.tsx'

const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

interface TaskProps { task: Task; all: Task[]; progress: Progress | undefined; worker: Person | undefined; isFirst: boolean; author: string | undefined; isKnown: boolean; /** Where the user answers the worker. */ answer?: ReactNode; onEdit: () => void; /** Begins a draft for the worker from the report of a research lead. */ onDraft?: () => void; /** Missing inside the request itself. */ onRequest?: (id: string) => void }

export function TaskView({ task, all, progress, worker, isFirst, author, isKnown, answer, onEdit, onDraft, onRequest }: TaskProps) {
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
    return send('POST', `${url}/actions`, { do: what, ...((what === 'queue' || what === 'back') && { seen }) })
  })
  const { status, request } = task
  const isStopped = status === 'needsYou' || isPaused(task)
  const before = (request?.after ?? []).flatMap((id) => all.find((t) => t.id === id) ?? [])
  const waits = waitsFor(task, all)
  const button = (label: string, onClick: () => void, className = 'button') => <button type="button" className={className} disabled={busy} onClick={onClick}>{label}</button>
  const part = (title: string, text: string) => text && <><h5>{title}</h5><MessageText text={text} isExact /></>
  const when = task.endedAt ? `, finished ${day.format(new Date(task.endedAt))}` : task.startedAt ? `, started ${day.format(new Date(task.startedAt))}` : ''
  return (
    <article className={`task ${status}`} id={`task-${task.id}`}>
      <header>
        {worker && <Face person={worker} size={36} />}
        <div>
          <h4>{task.title}</h4>
          <small>{task.repo}{worker ? `, ${worker.name}` : ''}{when}</small>
        </div>
        <span className={`pill ${status}`}>{statusText(task)}</span>
      </header>
      <TaskProgress task={task} progress={progress} worker={worker?.name ?? (task.lead ? 'The research lead' : 'The worker')} />
      {task.report && (isStopped || needsDecision(task, all)) && <div className="task-report">{part(isStopped ? `What the ${task.lead ? 'lead' : 'worker'} said last` : 'Result', isStopped ? withoutNeeded(task.report) : task.report)}{isStopped && neededBlocks(task.report) !== '' && <MessageText text={neededBlocks(task.report)} />}</div>}
      {(status === 'needsYou' || status === 'working' || status === 'done') && answer}
      {status === 'waiting' && waits && <p className="role">{waits}</p>}
      {status === 'onHold' && <p className="role">{request ? 'Rests until you bring the request back.' : 'Rests until you bring it back.'} <HeldBy tasks={[task]} /></p>}
      {request && !onRequest && status === 'draft' && before.length > 0 && <p className="role">Starts after {before.map((b) => `“${b.title}”`).join(' and ')}</p>}
      {request?.showFirst && <p className="role">{request.decision !== null ? `You decided: ${request.decision || 'agreed'}` : 'You see the result first, before the next tasks start.'}</p>}
      {request && onRequest && <p className="role">Part of the request <button type="button" className="quiet" onClick={() => onRequest(request.id)}>{request.name}</button></p>}
      {status === 'done' && task.report && !needsDecision(task, all) && <details open={task.lead}><summary>{task.lead ? 'Report' : 'Result'}</summary><MessageText text={task.report} isExact /></details>}
      {status === 'done' && task.file && <p className="role">Saved as <code>{task.file}</code></p>}
      {status === 'done' && progress && <details><summary>Steps</summary><StepBoxes steps={progress.steps} /></details>}
      <details open={status === 'draft'}>
        <summary>What to do</summary>
        {part('Goal', task.goal)}{part('Not included', task.notIncluded)}{part('Done when', task.doneWhen)}
        {task.workflow && part('Workflow', task.workflow)}
        <small>{author ? `Written by ${author}` : 'Written by you'}</small>
      </details>
      <div className="flow-row">
        {status === 'draft' && isKnown && !request && button('Put into the queue', () => void act('queue'), 'primary')}
        {status === 'onHold' && (isKnown || task.wasDraft) && !request && button(backLabel([task]), () => void act('back'), 'primary')}
        {(status === 'draft' || status === 'waiting' || status === 'onHold') && button('Edit', onEdit)}
        {status === 'waiting' && !isFirst && button('Do this next', () => void act('next'))}
        {(status === 'waiting' || (status === 'onHold' && !request && !task.wasDraft)) && button('Back to drafts', () => void act('draft'))}
        {(status === 'draft' || status === 'waiting') && !request && button('Put on hold', () => void act('hold'))}
        {(status === 'working' || status === 'needsYou') && button('Mark as done', () => void act('done'))}
        {status === 'done' && task.lead && isKnown && onDraft && button('Make a task from it', onDraft, 'primary')}
        {status === 'done' && button('Copy back to drafts', () => void act('again'))}
        {!(request && !onRequest) && status !== 'working' && status !== 'needsYou' && button('Delete', () => void run(() => send('DELETE', url)), 'quiet')}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </article>
  )
}
