import { createContext, useContext, useState } from 'react'
import type { ReactNode } from 'react'
import { backLabel, canRest } from '../shared/requests.ts'
import { restTarget } from '../shared/rest.ts'
import type { WrittenRest } from '../shared/rest.ts'
import type { Task } from '../shared/tasks.ts'
import { send } from './api.ts'
import { HeldBy } from './HeldBy.tsx'
import { MessageText } from './MessageText.tsx'
import { contentOf } from './TaskEditor.tsx'

/** The tasks as they are now. Null where nobody knows them. */
export const TasksContext = createContext<Task[] | null>(null)

const shownOf = (task: Task) => { const { workflow: _, ...seen } = contentOf(task); return seen }

/** What a coordinator has put on hold or wants to bring back, as it is now, with the button that fits. */
export function RestCard({ rest, children }: { rest: WrittenRest; /** Shows a text with likely secrets covered. */ children: (text: string) => ReactNode }) {
  const tasks = useContext(TasksContext)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const target = tasks && restTarget(rest, tasks)
  const held = target?.tasks.filter((t) => t.status === 'onHold') ?? []
  const canHold = rest.kind === 'hold' && held.length === 0 && (target?.tasks.some(canRest) ?? false)
  const run = async (path: string, body?: object) => {
    setBusy(true)
    setError(null)
    try {
      await send('POST', path, body)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const url = target && (target.id !== null ? `/api/requests/${encodeURIComponent(target.id)}` : `/api/tasks/${encodeURIComponent(target.tasks[0]!.id)}/actions`)
  const isRequest = target?.id != null
  const hold = () => run(isRequest ? `${url}/hold` : url!, isRequest ? undefined : { do: 'hold' })
  const bringBack = () => run(isRequest ? `${url}/start` : url!, isRequest ? { from: 'onHold', seen: held.map((t) => ({ id: t.id, ...shownOf(t) })) } : { do: 'back', seen: shownOf(held[0]!) })
  return (
    <section className="rest-card">
      <header>
        <span className={`pill ${held.length > 0 ? 'onHold' : 'draft'}`}>{held.length > 0 ? 'On hold' : 'Not on hold'}</span>
        {rest.project && <span>{children(rest.project)}</span>}
      </header>
      <div className="card-title">{children(rest.request ?? rest.task!)}</div>
      {tasks && !target && <p>EverTower finds no open work with this name, or more than one.</p>}
      {held.length > 0 && <p>Nothing here starts until you bring it back.{held.some((t) => t.wasDraft) && ' Drafts come back as drafts.'} <HeldBy tasks={held} /></p>}
      {held.map((t) => <details key={t.id}><summary>{t.title} <small>{t.repo}</small></summary><MessageText text={[t.goal, t.notIncluded && `Not included:\n${t.notIncluded}`, t.doneWhen && `Done when:\n${t.doneWhen}`].filter(Boolean).join('\n\n')} isExact /></details>)}
      {held.length > 0 && <button type="button" className="primary" disabled={busy} onClick={() => void bringBack()}>{backLabel(held)}</button>}
      {canHold && <button type="button" className="button" disabled={busy} onClick={() => void hold()}>Put on hold</button>}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  )
}
