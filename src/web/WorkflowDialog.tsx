import { useEffect, useState } from 'react'
import { AFTER_TEXT, afterText, kindOf, leaderRole, leads, stepsFor, MOST_STEPS, MOST_TASKS_BETWEEN, TEMPLATES, WHEN_TEXT, whenText } from '../shared/workflows.ts'
import type { After, Step, When, Workflow } from '../shared/workflows.ts'
import type { HelperRole, Person, PersonState, StepState, WorkflowState } from '../shared/types.ts'
import { isLead } from '../shared/lead.ts'
import { isSameRole } from '../shared/roles.ts'
import type { ImportState } from '../shared/imports.ts'
import type { Role } from '../shared/types.ts'
import { loadHelperRoles, loadImportFile, send } from './api.ts'
import { FolderFooter } from './FolderFooter.tsx'
import { ImportView } from './ImportView.tsx'
import type { Imported, ImportSource } from './ImportView.tsx'
import { Dropdown } from './Dropdown.tsx'
import { Modal } from './Modal.tsx'
import { ObstacleBox } from './Obstacle.tsx'
import { roleOption, tintOf } from './PersonWindow.tsx'
import { RoleIcon } from './RoleIcon.tsx'
import { RunHelpers } from './RunHelpers.tsx'

const plainStep = ({ id, role, task, when, then, print }: Step): Step => ({ id, role, task, when, then, ...(print && { print }) })
/** For another project, which may have its own instructions for the role. */
const withoutPrint = ({ print, ...step }: Step): Step => step
const newStep = (role: string): Step => ({ id: crypto.randomUUID(), role, task: '', when: { every: 1 }, then: leads(role) ? 'next' : 'worker' })
const fresh = (repo: string, name: string, steps: Omit<Step, 'id'>[], isDefault: boolean, lead = false): Workflow =>
  ({ id: crypto.randomUUID(), repo, name, isDefault, ...(lead && { lead }), steps: steps.map((s) => ({ ...s, id: crypto.randomUUID() })) })
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

function moved<T>(list: T[], from: number, to: number): T[] {
  const rest = list.filter((_, i) => i !== from)
  return [...rest.slice(0, to), list[from]!, ...rest.slice(to)]
}

const WHENS: Record<keyof typeof WHEN_TEXT, When> = { task: { every: 1 }, some: { every: 3 }, daily: 'daily', asked: 'asked' }
const WHEN_OPTIONS = Object.entries(WHEN_TEXT).map(([value, label]) => ({ value, label }))
const afterOptions = (lead: boolean) => (Object.keys(AFTER_TEXT) as After[]).map((value) => ({ value, label: afterText(value, lead) }))

interface EditorProps { lead: boolean; step: Step; number: number; count: number; roles: HelperRole[]; onChange: (step: Step) => void; onMove: (by: -1 | 1) => void; onRemove: () => void }

function StepEditor({ lead, step, number, count, roles, onChange, onMove, onRemove }: EditorProps) {
  const helper = roles.find((r) => r.name === step.role)
  const obstacle = helper?.obstacle
  const isChanged = !leads(step.role) && step.print !== undefined && helper?.print != null && helper.print !== step.print
  // The step's own role is there from the start, before the list has arrived.
  const known = leads(step.role) || roles.some((r) => r.name === step.role) ? roles : [{ name: step.role, obstacle: null }, ...roles]
  const options = [roleOption(leaderRole(lead)), ...known.map((r) => roleOption(r.name, r.obstacle))]
  const chooseRole = (role: string) => onChange({ ...withoutPrint(step), role, then: leads(role) ? 'next' : leads(step.role) ? 'worker' : step.then })
  return (
    <li className={`flow-step ${tintOf(step.role)}`} aria-label={`Step ${number}`}>
      <span className="role-badge"><RoleIcon role={step.role} size={24} /></span>
      <div className="flow-fields">
        <div className="flow-row">
          <Dropdown label={`Who does step ${number}`} value={step.role} options={options} onChange={chooseRole} />
          <button type="button" className="button" aria-label={`Move step ${number} up`} disabled={number === 1} onClick={() => onMove(-1)}>↑</button>
          <button type="button" className="button" aria-label={`Move step ${number} down`} disabled={number === count} onClick={() => onMove(1)}>↓</button>
          <button type="button" className="button" aria-label={`Remove step ${number}`} onClick={onRemove}>×</button>
        </div>
        <textarea rows={2} aria-label={`Task of step ${number}`} placeholder="What is done in this step?" maxLength={1000} value={step.task} onChange={(e) => onChange({ ...step, task: e.target.value })} />
        <div className="flow-row">
          <Dropdown label={`When step ${number} is done`} value={kindOf(step.when)} options={WHEN_OPTIONS} onChange={(kind) => onChange({ ...step, when: WHENS[kind as keyof typeof WHEN_TEXT] })} />
          {typeof step.when === 'object' && step.when.every > 1 && (
            <label className="flow-every">every <input type="number" min={2} max={MOST_TASKS_BETWEEN} aria-label={`Tasks between runs of step ${number}`} value={step.when.every} onChange={(e) => onChange({ ...step, when: { every: Math.min(MOST_TASKS_BETWEEN, Math.max(2, Number(e.target.value) || 2)) } })} /> tasks</label>
          )}
          {!leads(step.role) && <Dropdown label={`Result of step ${number}`} value={step.then} options={afterOptions(lead)} onChange={(then) => onChange({ ...step, then: then as After })} />}
        </div>
        {isChanged && (
          <div className="obstacle" role="status">
            <p><b>The instructions of the {step.role} have changed since you accepted them.</b></p>
            <details><summary>Show the new instructions</summary><pre>{helper.text}</pre></details>
            <button type="button" className="button" onClick={() => onChange({ ...step, print: helper.print! })}>Accept the new instructions</button>
          </div>
        )}
        {obstacle && <ObstacleBox obstacle={obstacle} />}
      </div>
    </li>
  )
}

function Editor({ workflow, isNew, hasLead, onCancel, onSaved }: { workflow: Workflow; /** In the project. */ hasLead: boolean; isNew: boolean; onCancel: () => void; onSaved: (id: string) => Promise<void> }) {
  const [draft, setDraft] = useState(workflow)
  const [roles, setRoles] = useState<HelperRole[]>([])
  const lead = draft.lead ?? false
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let isOpen = true
    loadHelperRoles(workflow.repo, lead).then((r) => { if (isOpen) setRoles(r) }, (e: unknown) => { if (isOpen) setError(messageOf(e)) })
    return () => { isOpen = false }
  }, [workflow.repo, lead])
  const setSteps = (steps: Step[]) => setDraft({ ...draft, steps })
  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      const { id, ...body } = draft
      // A new step gets the instructions as they were when this window opened.
      const printOf = (s: Step) => s.print ?? roles.find((r) => r.name === s.role)?.print
      const steps = body.steps.map((s) => { const print = printOf(s); return print ? { ...s, print } : s })
      await send('PUT', `/api/workflows/${id}`, { ...body, steps })
      await onSaved(id)
    } catch (e) {
      setError(messageOf(e))
      setBusy(false)
    }
  }
  return (
    <form className="flow-editor" onSubmit={(e) => { e.preventDefault(); void save() }}>
      <h2>{isNew ? `New workflow for ${workflow.repo}` : `Edit ${workflow.name}`}</h2>
      <label>Name<input type="text" value={draft.name} maxLength={60} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
      {(hasLead || lead) && (
        <div className="flow-lead">
          <span>Who leads it</span>
          <Dropdown label="Who leads it" value={leaderRole(lead)} options={[{ value: leaderRole(), label: 'The worker' }, { value: leaderRole(true), label: 'The research lead' }]} onChange={(who) => setDraft({ ...draft, lead: isLead(who), steps: stepsFor(draft.steps, isLead(who)) })} />
          {lead && <small>For research beside the worker. All helpers only read files and search the web.</small>}
        </div>
      )}
      <label className="check"><input type="checkbox" checked={draft.isDefault} onChange={(e) => setDraft({ ...draft, isDefault: e.target.checked })} /> Use this one when I don’t say anything else</label>
      <ol className="flow">
        {draft.steps.map((step, i) => (
          <StepEditor key={step.id} lead={lead} step={step} number={i + 1} count={draft.steps.length} roles={roles}
            onChange={(next) => setSteps(draft.steps.map((s) => (s.id === step.id ? next : s)))}
            onMove={(by) => setSteps(moved(draft.steps, i, i + by))} onRemove={() => setSteps(draft.steps.filter((s) => s.id !== step.id))} />
        ))}
      </ol>
      {draft.steps.length < MOST_STEPS && <button type="button" className="new-agents" onClick={() => setSteps([...draft.steps, newStep(leaderRole(lead))])}>+ Add step</button>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button type="button" onClick={onCancel}>Cancel</button>
        <button type="submit" className="primary" disabled={busy}>Save</button>
      </div>
    </form>
  )
}

const FOUND_TEXT = { new: 'Found', used: 'In use', changed: 'Has changed' } as const
const day = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' })
/** What a role may do, said honestly: a command line can change anything. */
const limitsOf = ({ tools }: StepState): string =>
  !tools ? 'May use every tool.' : tools.includes('Bash') ? `May use ${tools.join(', ')}. With Bash, only its instructions keep it from changing files.` : `May only use ${tools.join(', ')}.`

const StepView = ({ step, lead }: { step: StepState; lead: boolean }) => (
  <li className={`flow-step ${tintOf(step.role)}`}>
    <span className="role-badge"><RoleIcon role={step.role} size={24} /></span>
    <div className="flow-fields">
      <p><b className="flow-role">{step.role}</b> <span className="flow-when">{whenText(step.when)}</span></p>
      <p>{step.task}</p>
      {!leads(step.role) && <>
        <small>{afterText(step.then, lead)}. {step.last ? `Last run ${day.format(new Date(step.last))}.` : 'Hasn’t run yet.'} {step.isDue && !step.obstacle && 'Due with the next task.'}</small>
        {step.file && <small>{limitsOf(step)} Instructions: {step.file}</small>}
        {step.obstacle && <ObstacleBox obstacle={step.obstacle} />}
      </>}
    </div>
  </li>
)

/** Tried out: Copilot finds a new role only when a session starts or continues. Changed instructions count at once. */
function CopilotNote({ project, people, states, workflow, roles }: { project: string; people: Person[]; states: PersonState[]; workflow: Workflow; roles: Role[] }) {
  const worker = people.find((p) => p.repo === project && isSameRole(p.role, 'worker') && !p.candidate && !p.former && p.tool === 'copilot')
  const isOpen = states.some((s) => s.personId === worker?.id && s.status !== 'offline')
  const own = workflow.steps.some((s) => roles.some((r) => r.source === 'own' && isSameRole(r.name, s.role)))
  if (!worker || !isOpen || !own) return null
  return <p className="obstacle" role="status">{worker.name} is open in GitHub Copilot, which doesn’t see roles added after its session started. If one is new, close that session in its terminal and continue it with <code>copilot --continue</code> in the same folder.</p>
}

/** Claude Code reads the list of permitted helpers when the session starts. */
function LeadNote({ project, people, states, workflow, roles }: { project: string; people: Person[]; states: PersonState[]; workflow: Workflow; roles: Role[] }) {
  const lead = people.find((p) => p.repo === project && isLead(p.role) && !p.candidate && !p.former)
  const isOpen = states.some((s) => s.personId === lead?.id && s.status !== 'offline')
  const own = workflow.steps.some((s) => roles.some((r) => r.source === 'own' && isSameRole(r.name, s.role)))
  if (!workflow.lead || !lead || !isOpen || !own) return null
  return <p className="obstacle" role="status">{lead.name} is open in Claude Code, which only lets a research lead start helpers it knew when its session began. If one is new, close that session, and start it again with the command in the profile of {lead.name}.</p>
}

interface Props { /** Missing when nothing can be imported. */ imports?: ImportState | undefined; roles?: Role[]; workflows: WorkflowState[]; projects: string[]; people: Person[]; states: PersonState[]; onClose: () => void; onSaved: () => Promise<void> }

/** Per project: who does what, and when. */
export function WorkflowDialog({ imports, roles = [], workflows, projects, people, states, onClose, onSaved }: Props) {
  const [project, setProject] = useState(() => workflows[0]?.repo ?? projects[0] ?? '')
  const [chosenId, setChosenId] = useState<string | null>(null)
  const [editing, setEditing] = useState<{ workflow: Workflow; isNew: boolean; file?: Imported['file'] } | null>(null)
  const [source, setSource] = useState<ImportSource | null>(null)
  const [error, setError] = useState<string | null>(null)
  const own = workflows.filter((w) => w.repo === project)
  const chosen = own.find((w) => w.id === chosenId) ?? own.find((w) => w.isDefault) ?? own[0]
  const open = (repo: string, id: string | null) => { setProject(repo); setChosenId(id); setEditing(null); setSource(null); setError(null) }
  const freeName = (repo: string, name: string) => {
    const taken = workflows.filter((w) => w.repo === repo).map((w) => w.name.toLowerCase())
    return [name, ...Array.from({ length: taken.length + 1 }, (_, i) => `${name} ${i + 2}`)].find((n) => !taken.includes(n.toLowerCase()))!
  }
  const hasLead = (repo: string) => people.some((p) => p.repo === repo && isLead(p.role) && !p.candidate && !p.former)
  /** The first one of each leader is their default. */
  const isFirst = (repo: string, lead: boolean) => !workflows.some((w) => w.repo === repo && Boolean(w.lead) === lead)
  const start = (repo: string, name: string, steps: Omit<Step, 'id'>[], lead = false) => { open(repo, null); setEditing({ workflow: fresh(repo, freeName(repo, name), steps, isFirst(repo, lead), lead), isNew: true }) }
  const remove = async (id: string) => {
    try {
      await send('DELETE', `/api/workflows/${id}`)
      await onSaved()
    } catch (e) {
      setError(messageOf(e))
    }
  }
  const others = projects.filter((p) => p !== project)
  const readFile = async (file: string) => {
    const found = imports?.files.find((f) => f.file === file)
    const used = workflows.find((w) => w.id === found?.workflow)
    try {
      const { text, before } = await loadImportFile(file)
      setEditing(null)
      setError(null)
      setSource({ text, file, ...(found && { hash: found.hash }), ...(used && { before, workflow: { id: used.id, repo: used.repo } }) })
    } catch (e) {
      setError(messageOf(e))
    }
  }
  /** The roles are there now. The user looks at the steps once more before the workflow is saved. */
  const imported = async ({ repo, name, lead, steps, workflow, file }: Imported) => {
    await onSaved()
    const before = workflows.find((w) => w.id === workflow)
    open(repo, before?.id ?? null)
    const next = fresh(repo, before ? name : freeName(repo, name), steps, before?.isDefault ?? isFirst(repo, lead), lead)
    setEditing({ workflow: before ? { ...next, id: before.id } : next, isNew: !before, file })
  }
  const saved = async (id: string) => {
    if (editing?.file) await send('POST', `/api/imports/files/${encodeURIComponent(editing.file.name)}/used`, { hash: editing.file.hash, workflow: id })
    await onSaved()
    open(editing!.workflow.repo, id)
  }
  return (
    <Modal label="Workflows" className="dialog role-window flow-window" onClose={onClose}>
      <header>
        <h1>Workflows</h1>
        <p className="role">Who does what in a project, and when. The project’s worker leads it and starts the helpers, or its research lead does.</p>
        <button type="button" className="button" onClick={onClose}>Done</button>
      </header>
      <div className="flow-panes">
        <nav className="flow-projects" aria-label="Projects">
          {projects.map((p) => (
            <section key={p}>
              <button type="button" className="entry" aria-pressed={!source && p === project && !chosen} onClick={() => open(p, null)}><b>{p}</b></button>
              {workflows.filter((w) => w.repo === p).map((w) => (
                <button key={w.id} type="button" className="entry flow-entry" aria-pressed={!source && p === project && w.id === chosen?.id} onClick={() => open(p, w.id)}>{w.name}{(w.isDefault || w.lead) && <small>{[w.lead && 'Research', w.isDefault && 'Default'].filter(Boolean).join(', ')}</small>}</button>
              ))}
            </section>
          ))}
          {imports && projects.length > 0 && (
            <section aria-label="Files">
              <button type="button" className="entry new" onClick={() => { setEditing(null); setError(null); setSource({ text: '' }) }}>+ Import a workflow</button>
              {imports.files.map((f) => (
                <button key={f.file} type="button" className="entry flow-entry" aria-pressed={source?.file === f.file} onClick={() => void readFile(f.file)}><span>{f.name ?? f.file}<small>{f.file}</small></span><small className={`found-${f.problem ? 'problem' : f.state}`}>{f.problem ? 'Must be fixed' : FOUND_TEXT[f.state]}</small></button>
              ))}
            </section>
          )}
          {projects.length === 0 && <p className="role">Add an agent first. Its project then appears here.</p>}
        </nav>
        <section className="flow-main" aria-label="Chosen workflow">
          {(editing?.workflow ?? (source ? null : chosen)) && <CopilotNote project={editing?.workflow.repo ?? project} people={people} states={states} workflow={editing?.workflow ?? chosen!} roles={roles} />}
          {(editing?.workflow ?? (source ? null : chosen)) && <LeadNote project={editing?.workflow.repo ?? project} people={people} states={states} workflow={editing?.workflow ?? chosen!} roles={roles} />}
          {editing ? <Editor key={editing.workflow.id} workflow={editing.workflow} isNew={editing.isNew} hasLead={hasLead(editing.workflow.repo)} onCancel={() => setEditing(null)} onSaved={saved} /> : source && imports ? <ImportView key={`${source.file ?? ''} ${source.hash ?? ''}`} source={source} state={imports} roles={roles} projects={projects} project={project} onRead={(file) => void readFile(file)} onCancel={() => setSource(null)} onReady={imported} /> : <>
            {chosen && <>
              <div className="flow-title">
                <h2>{chosen.name}</h2>
                <button type="button" className="button" onClick={() => setEditing({ workflow: { ...chosen, steps: chosen.steps.map(plainStep) }, isNew: false })}>Edit</button>
                {imports && <a className="button" href={`/api/workflows/${chosen.id}/export`} download>Export</a>}
                <button type="button" className="quiet" onClick={() => void remove(chosen.id)}>Delete</button>
              </div>
              <ol className="flow">{chosen.steps.map((s) => <StepView key={s.id} step={s} lead={chosen.lead ?? false} />)}</ol>
              <RunHelpers workflow={chosen} people={people} states={states} />
              {others.length > 0 && <div className="flow-copy"><Dropdown label="Copy to another project" placeholder="Copy to another project" value="" options={others.map((p) => ({ value: p, label: p }))} onChange={(p) => start(p, chosen.name, chosen.steps.map(plainStep).map(withoutPrint), chosen.lead)} /></div>}
            </>}
            {project && <section className="flow-start" aria-label="New workflow">
              <h2>{chosen ? `Add another workflow to ${project}` : `${project} has no workflow`}</h2>
              {!chosen && <p className="role">Its worker works alone. Add a workflow only if you want helpers or fixed steps.</p>}
              <ul>
                {TEMPLATES.filter((t) => !t.lead || hasLead(project)).map((t) => <li key={t.name}><button type="button" className="flow-template" onClick={() => start(project, t.name, t.steps, t.lead)}><b>{t.name}</b><small>{t.about}</small></button></li>)}
                <li><button type="button" className="flow-template" onClick={() => start(project, 'My workflow', [{ role: 'worker', task: 'Do the task.', when: { every: 1 }, then: 'next' }])}><b>Empty</b><small>Choose every step yourself</small></button></li>
              </ul>
            </section>}
            {error && <p className="error" role="alert">{error}</p>}
          </>}
        </section>
      </div>
      {imports && <FolderFooter kind="workflows" dir={imports.dir} text={imports.problem ?? 'Files in this folder appear here by themselves:'} then="" />}
    </Modal>
  )
}
