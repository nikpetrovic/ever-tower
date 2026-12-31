import { useState } from 'react'
import type { FormEvent } from 'react'
import type { Task } from '../shared/tasks.ts'
import type { Person, WorkflowState } from '../shared/types.ts'
import { isLead } from '../shared/lead.ts'
import { send } from './api.ts'
import { Dropdown } from './Dropdown.tsx'

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))
export type Content = Pick<Task, 'repo' | 'title' | 'goal' | 'notIncluded' | 'doneWhen' | 'workflow' | 'lead'>
export const contentOf = ({ repo, title, goal, notIncluded, doneWhen, workflow, lead }: Task): Content => ({ repo, title, goal, notIncluded, doneWhen, workflow, ...(lead && { lead: true }) })
export const emptyTask = (repo: string): Content => ({ repo, title: '', goal: '', notIncluded: '', doneWhen: '', workflow: null })

export function TaskEditor({ id, first, projects, people, workflows, onCancel, onSaved }: { id: string | null; first: Content; projects: string[]; /** Who takes tasks: the workers, and the research leads. */ people: Person[]; workflows: WorkflowState[]; onCancel: () => void; onSaved: (repo: string) => void }) {
  const [task, setTask] = useState(first)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const own = workflows.filter((w) => w.repo === task.repo && Boolean(w.lead) === Boolean(task.lead))
  const [worker, lead] = [false, true].map((l) => people.find((p) => p.repo === task.repo && isLead(p.role) === l))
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
      <Dropdown id="task-project" value={task.repo} placeholder="Choose a project" options={projects.map((p) => ({ value: p, label: p }))} onChange={(repo) => setTask({ ...task, repo, workflow: null, lead: undefined })} />
      {(lead || task.lead) && <>
        <label htmlFor="task-who">Who does it</label>
        <Dropdown id="task-who" value={task.lead ? 'lead' : 'worker'} options={[{ value: 'worker', label: worker ? `${worker.name}, worker` : 'The worker' }, { value: 'lead', label: lead ? `${lead.name}, research lead` : 'The research lead' }]} onChange={(who) => setTask({ ...task, workflow: null, lead: who === 'lead' || undefined })} />
        <p className="hint">{task.lead ? 'Finds something out and writes a report, while the worker goes on. Changes nothing in the project.' : 'Builds it in the project.'}</p>
      </>}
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
