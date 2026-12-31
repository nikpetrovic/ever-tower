import type { ReactNode } from 'react'
import type { WrittenTask } from '../shared/tasks.ts'

/** A task as an agent has written it in a conversation. Everything in it is shown, because the user decides about it. */
export function TaskCard({ task, children }: { task: WrittenTask; /** Shows a text with its lists, and with likely secrets covered. */ children: (text: string) => ReactNode }) {
  const part = (title: string, text: string | undefined) => text && <><dt>{title}</dt><dd>{children(text)}</dd></>
  return (
    <section className="task-card">
      <header><span className="pill draft">Task for {children(task.project)}</span>{task.request && <span className="card-request">Part of {children(task.request)}</span>}</header>
      <div className="card-title">{children(task.title)}</div>
      <dl>
        {part('Starts after', task.after?.join('\n'))}
        {part('Goal', task.goal)}
        {part('Not included', task.notIncluded)}
        {part('Done when', task.doneWhen)}
        {task.showFirst && part('Result', 'You see it first, before the next task starts.')}
      </dl>
    </section>
  )
}
