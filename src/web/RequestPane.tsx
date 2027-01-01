import { useState } from 'react'
import type { ReactNode } from 'react'
import { backLabel, canRest, needsDecision, requestProblem } from '../shared/requests.ts'
import type { RequestView } from '../shared/requests.ts'
import type { Progress } from '../shared/steps.ts'
import { statusText } from '../shared/tasks.ts'
import type { Task } from '../shared/tasks.ts'
import { send } from './api.ts'
import { HeldBy } from './HeldBy.tsx'
import { Bar, shownPercent } from './TaskProgress.tsx'

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))
const shown = ({ id, repo, title, goal, notIncluded, doneWhen, lead }: Task) => ({ id, repo, title, goal, notIncluded, doneWhen, lead: Boolean(lead) })

/** The tasks in boxes, in their order. They differ in size, so there is no percentage for all of them together. */
function Track({ tasks, all, progress }: { tasks: Task[]; all: Task[]; progress: Record<string, Progress> }) {
  return (
    <ol className="track" aria-label="Tasks in their order">
      {tasks.map((t) => {
        const percent = shownPercent(t, progress[t.id])
        const state = needsDecision(t, all) ? 'needsYou' : t.status
        const isOn = t.status === 'working' || t.status === 'needsYou'
        return (
          <li key={t.id} className={state}>
            <button type="button" title="Go to this task" onClick={() => document.getElementById(`task-${t.id}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' })}>
              <small>{t.repo}</small>
              <b>{t.title}</b>
              <span className={`pill ${state}`}>{needsDecision(t, all) ? 'Your decision' : statusText(t)}{isOn && percent !== null && ` ${percent}%`}</span>
              {isOn && <Bar percent={percent} label={`Progress of “${t.title}” in short`} tone={t.status === 'needsYou' ? 'needsYou' : 'working'} />}
            </button>
          </li>
        )
      })}
    </ol>
  )
}

interface Props { progress: Record<string, Progress>; request: RequestView; all: Task[]; projects: string[]; withWorker: string[]; onGone: () => void; children: (task: Task) => ReactNode }

/** All tasks of one request in their order, with one button to start them. */
export function RequestPane({ request, all, progress, projects, withWorker, onGone, children }: Props) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const { tasks } = request
  const drafts = tasks.filter((t) => t.status === 'draft')
  const done = tasks.filter((t) => t.status === 'done').length
  const held = tasks.filter((t) => t.status === 'onHold')
  const isOn = tasks.some((t) => t.status === 'working' || t.status === 'needsYou')
  const problem = drafts.length > 0 || held.some((t) => !t.wasDraft) ? requestProblem(request, projects, withWorker) : null
  const url = `/api/requests/${encodeURIComponent(request.id)}`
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
  const stops = tasks.some((t) => t.request?.showFirst && t.status !== 'done')
  return (
    <>
      <div className="flow-title">
        <h2>{request.name}</h2>
        {drafts.length > 0 && <button type="button" className="primary" disabled={busy || problem !== null} onClick={() => void run(() => send('POST', `${url}/start`, { seen: drafts.map(shown) }))}>{drafts.length === tasks.length ? 'Start all' : `Start the other ${drafts.length}`}</button>}
        {held.length > 0 && <button type="button" className="primary" disabled={busy || (problem !== null && held.some((t) => !t.wasDraft))} onClick={() => void run(() => send('POST', `${url}/start`, { from: 'onHold', seen: held.map(shown) }))}>{backLabel(held)}</button>}
        {tasks.some(canRest) && <button type="button" className="button" disabled={busy} onClick={() => void run(() => send('POST', `${url}/hold`))}>Put the request on hold</button>}
      </div>
      <p className="role">{drafts.length === tasks.length ? 'Nobody works on this until you start it. Each worker then begins when the tasks before are done, and gets their results.' : `${done} of ${tasks.length} tasks done.`}{held.length === 0 && stops && ' It stops for your decision where it says so.'}</p>
      {held.length > 0 && <p className="on-hold" role="status"><b>On hold.</b> {isOn ? 'The task that has begun goes on, and nothing else starts' : 'Nothing starts'} until you bring it back. The order, the results and open decisions stay as they are.{held.some((t) => t.wasDraft) && ' Drafts come back as drafts.'} <HeldBy tasks={held} /></p>}
      {problem && <p className="error" role="status">{problem}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <Track {...{ tasks, all, progress }} />
      <ol className="request-tasks" aria-label="What each task is about">
        {tasks.map((t) => <li key={t.id}>{children(t)}</li>)}
      </ol>
      {!isOn && <button type="button" className="quiet" disabled={busy} onClick={() => void run(async () => { await send('DELETE', url); onGone() })}>Delete this request</button>}
    </>
  )
}
