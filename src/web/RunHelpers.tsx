import { useState } from 'react'
import { isSameRole } from '../shared/roles.ts'
import { leaderRole, leads } from '../shared/workflows.ts'
import type { Person, PersonState, StepState, WorkflowState } from '../shared/types.ts'
import { sendMessage } from './api.ts'
import { addressOf, chatReceivers, EMPTY_DRAFT } from './draft.ts'

const list = new Intl.ListFormat('en')

/** Asks the one who leads the workflow to start helpers. The message is seen in the feed like any other. */
export function RunHelpers({ workflow, people, states }: { workflow: WorkflowState; people: Person[]; states: PersonState[] }) {
  const [note, setNote] = useState<{ text: string; isError: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const worker = people.find((p) => p.repo === workflow.repo && isSameRole(p.role, leaderRole(workflow.lead)) && !p.candidate && !p.former)
  const receiver = worker && chatReceivers(EMPTY_DRAFT, [worker], states)[0]
  const helpers = workflow.steps.map((step, i) => ({ step, number: i + 1 })).filter(({ step }) => !leads(step.role) && !step.obstacle)
  if (helpers.length === 0) return null
  const problem = !worker ? `${workflow.repo} has no ${leaderRole(workflow.lead)} in EverTower yet, so nobody can start the helpers.`
    : receiver?.blocked ?? (receiver?.session ? null : `${worker.name} isn’t running. Start their session, then you can run helpers.`)
  const run = async (chosen: { step: StepState; number: number }[]) => {
    if (!receiver?.session) return
    setBusy(true)
    try {
      const steps = list.format(chosen.map(({ step, number }) => `step ${number} (${step.role})`))
      await sendMessage({ id: crypto.randomUUID(), to: [addressOf(receiver)], text: `Run these helpers of the workflow “${workflow.name}” now, on what has changed most recently: ${steps}. Only these.`, urgent: false, answers: null, audience: null })
      setNote({ text: `${worker!.name} has the request, and starts it when the current work is done.`, isError: false })
    } catch (e) {
      setNote({ text: e instanceof Error ? e.message : String(e), isError: true })
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="flow-run" aria-label="Run helpers">
      <h3>Run now</h3>
      {problem ? <p className="role">{problem}</p> : (
        <div className="flow-row">
          {helpers.map((h) => <button key={h.step.id} type="button" className="button" disabled={busy} onClick={() => void run([h])}>{h.step.role}</button>)}
          {helpers.length > 1 && <button type="button" className="new-agents" disabled={busy} onClick={() => void run(helpers)}>Run all</button>}
        </div>
      )}
      {note && <p className={note.isError ? 'error' : 'role'} role={note.isError ? 'alert' : 'status'}>{note.text}</p>}
    </section>
  )
}
