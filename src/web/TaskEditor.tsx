import { useState } from 'react'
import type { FormEvent } from 'react'
import type { Task } from '../shared/tasks.ts'
import type { WorkflowState } from '../shared/types.ts'
import { send } from './api.ts'
import { Dropdown } from './Dropdown.tsx'

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))
export type Content = Pick<Task, 'repo' | 'title' | 'goal' | 'notIncluded' | 'doneWhen' | 'workflow'>
export const contentOf = ({ repo, title, goal, notIncluded, doneWhen, workflow }: Task): Content => ({ repo, title, goal, notIncluded, doneWhen, workflow })
export const emptyTask = (repo: string): Content => ({ repo, title: '', goal: '', notIncluded: '', doneWhen: '', workflow: null })

export function TaskEditor({ id, first, projects, workflows, onCancel, onSaved }: { id: string | null; first: Content; projects: string[]; workflows: WorkflowState[]; onCancel: () => void; onSaved: (repo: string) => void }) {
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
