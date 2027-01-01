import { doneOf, currentStep, percentOf } from '../shared/steps.ts'
import type { Progress, StepMark, TaskStep } from '../shared/steps.ts'
import { isPaused } from '../shared/tasks.ts'
import type { Task } from '../shared/tasks.ts'
import { MessageText } from './MessageText.tsx'

const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' })
const MARK_TEXT: Record<StepMark, string> = { done: 'Done', now: 'Now', open: 'Later' }

const Tick = () => <svg className="tick" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.8 4.8L19.500 7.5" /></svg>

/** Without a percentage, nobody knows how far it is. */
export function Bar({ percent, label, tone }: { percent: number | null; label: string; tone: 'working' | 'needsYou' | 'done' }) {
  return (
    <div className={`bar ${tone} ${percent === null ? 'unknown' : ''}`.trim()} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} {...(percent !== null && { 'aria-valuenow': percent })}>
      <i style={percent === null ? undefined : { width: `${percent}%` }} />
    </div>
  )
}

/** Each step in a box of its own, in the order they are done. */
export function StepBoxes({ steps, isMoving = false }: { steps: TaskStep[]; isMoving?: boolean }) {
  const now = currentStep(steps)
  return (
    <ol className={`step-boxes ${isMoving ? 'moving' : ''}`.trim()}>
      {steps.map((s, i) => {
        const mark = s === now ? 'now' : s.mark === 'now' ? 'open' : s.mark
        return (
          <li key={i} className={mark} aria-current={mark === 'now' ? 'step' : undefined}>
            <span className="step-mark">{mark === 'done' ? <Tick /> : i + 1}<span className="for-readers">{MARK_TEXT[mark]}: </span></span>
            <MessageText text={s.text} />
          </li>
        )
      })}
    </ol>
  )
}

/** 100 only when the task is done: ticked steps alone don't mean that its result is there. */
export const shownPercent = ({ status }: Pick<Task, 'status'>, progress: Progress | undefined): number | null =>
  status === 'done' ? 100 : progress ? Math.min(percentOf(progress.steps), 99) : null

export function TaskProgress({ task, progress, worker }: { task: Task; progress: Progress | undefined; worker: string }) {
  const { status } = task
  if (status !== 'working' && status !== 'needsYou') return null
  const percent = shownPercent(task, progress)
  const done = progress ? doneOf(progress.steps) : 0
  const isAll = progress !== undefined && done === progress.steps.length
  const count = progress && `${done} of ${progress.steps.length} steps done`
  const text = status === 'needsYou' ? `${count ? `${count}. ` : ''}It waits for you.`
    : isAll ? `All steps done. ${worker} still has to finish the task.`
      : count ?? `${worker} hasn’t written down the steps yet.`
  return (
    <div className="progress">
      <div className="progress-head">
        <span>{text}</span>
        {percent !== null && <b>{percent}%</b>}
      </div>
      <Bar percent={percent} label={`Progress of “${task.title}”`} tone={status} />
      {progress && <StepBoxes steps={progress.steps} isMoving={status === 'working' && !isPaused(task)} />}
      {progress && <small>{worker} updated the steps at {time.format(new Date(progress.at))}.{progress.added > 0 && ` ${progress.added === 1 ? '1 step was' : `${progress.added} steps were`} added since the start.`}</small>}
    </div>
  )
}
