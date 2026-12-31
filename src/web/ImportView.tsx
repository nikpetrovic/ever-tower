import { useEffect, useState } from 'react'
import { firstChoice, isDecided, mergedInto, missingRoles, outcomeOf } from '../shared/importChoices.ts'
import type { Choices } from '../shared/importChoices.ts'
import { applyFix, EXAMPLE, hintsFor, importText } from '../shared/imports.ts'
import type { CheckedFile, ImportedStep, ImportState } from '../shared/imports.ts'
import { TOOL_NAMES } from '../shared/tools.ts'
import type { Role } from '../shared/types.ts'
import { checkImport, reviewImport, send } from './api.ts'
import { Dropdown } from './Dropdown.tsx'
import { ImportRole } from './ImportRole.tsx'
import { Changes } from './RoleFields.tsx'

/** Where the text comes from. */
export interface ImportSource { text: string; /** In the folder for workflows. */ file?: string; hash?: string; /** What it said when its workflow was saved. */ before?: string | null; workflow?: { id: string; repo: string } | undefined }
export interface Imported { repo: string; name: string; /** The research lead leads it. */ lead: boolean; steps: ImportedStep[]; workflow: string | null; file: { name: string; hash: string } | null }
interface Props { source: ImportSource; state: ImportState; roles: Role[]; projects: string[]; project: string; onRead: (file: string) => void; onCancel: () => void; onReady: (imported: Imported) => Promise<void> }

const WAIT_MS = 250
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** From a text to roles and steps. Nothing is saved before the last button. */
export function ImportView({ source, state, roles, projects, project, onRead, onCancel, onReady }: Props) {
  const [text, setText] = useState(source.text)
  const [checked, setChecked] = useState<{ of: string; result: CheckedFile } | null>(null)
  const [choices, setChoices] = useState<Choices>({})
  const [repo, setRepo] = useState(source.workflow?.repo ?? project)
  const [advice, setAdvice] = useState<{ suggestions: string[] } | 'asking' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (text.trim() === '') { setChecked(null); return }
    let isGone = false
    const timer = setTimeout(() => {
      checkImport(text).then((result) => {
        if (isGone) return
        setChecked({ of: text, result })
        // What the user has decided stays, as long as the role says the same.
        setChoices((before) => Object.fromEntries((result.draft?.roles ?? []).map((r) => {
          const old = before[r.name]
          return [r.name, old && old.basis === JSON.stringify(r) ? old : { ...firstChoice(r, roles), basis: JSON.stringify(r) }]
        })))
      }, (e: unknown) => { if (!isGone) setError(messageOf(e)) })
    }, WAIT_MS)
    return () => { isGone = true; clearTimeout(timer) }
    // The roles only matter for the first suggestion.
  }, [text])

  const { draft = null, problems = [], notes = [] } = checked?.result ?? {}
  const missing = draft ? missingRoles(draft, roles).map((r) => `There is no role “${r}”. Write its instructions in the file, or name one you have.`) : []
  const wrong = [...problems, ...missing]
  const isGood = draft !== null && wrong.length === 0 && checked?.of === text
  const undecided = draft?.roles.filter((r) => !isDecided(r.name, choices)) ?? []
  const outcome = isGood && undecided.length === 0 ? outcomeOf(draft, choices, roles) : null
  const onDisk = state.files.find((f) => f.file === source.file)
  const saves = (outcome?.create.length ?? 0) + (outcome?.replace.length ?? 0)

  const review = async () => {
    setAdvice('asking')
    setError(null)
    try {
      setAdvice(await reviewImport(text))
    } catch (e) {
      setAdvice(null)
      setError(messageOf(e))
    }
  }
  const finish = async () => {
    if (!outcome || !draft) return
    setBusy(true)
    setError(null)
    try {
      if (saves > 0) await send('POST', '/api/imports/roles', { create: outcome.create, replace: outcome.replace })
      await onReady({ repo, name: draft.name, lead: draft.lead ?? false, steps: outcome.steps, workflow: source.workflow?.repo === repo ? source.workflow.id : null, file: source.file && source.hash ? { name: source.file, hash: source.hash } : null })
    } catch (e) {
      setError(messageOf(e))
      setBusy(false)
    }
  }
  const choose = async (file: File | undefined) => {
    if (file) setText(await file.text())
  }
  return (
    <form className="flow-editor import-view" onSubmit={(e) => { e.preventDefault(); void finish() }}>
      <h2>{source.file ? `${source.workflow ? 'Update from' : 'Import'} ${source.file}` : 'Import a workflow'}</h2>
      {onDisk && onDisk.hash !== source.hash && <p className="obstacle" role="status">The file has just changed. <button type="button" className="button" onClick={() => onRead(onDisk.file)}>Read it again</button></p>}
      {source.workflow && <p className="role">The steps in the file replace those of the workflow, also those you changed here. Until you save, the workflow stays as it is.</p>}
      {source.before != null && <Changes title="What has changed in the file" before={source.before} after={source.text} />}
      {!source.file && <>
        <p className="role">Choose a file or paste its text. Nothing is saved before you have seen it.</p>
        <div className="flow-row">
          <label className="button import-file">Choose a file<input type="file" accept=".md,.txt,text/markdown,text/plain" onChange={(e) => void choose(e.target.files?.[0])} /></label>
          <button type="button" className="button" onClick={() => setText(EXAMPLE)}>Show an example</button>
          <a className="quiet" href="/api/imports/example" download="workflow.md">Download the example</a>
        </div>
      </>}
      <details className="import-text" open={text.trim() === '' || wrong.length > 0 || undefined}>
        <summary>The text</summary>
        <textarea rows={12} aria-label="Text of the workflow" spellCheck={false} value={text} onChange={(e) => { setText(e.target.value); setAdvice(null) }} />
      </details>
      {wrong.length > 0 && <section className="import-problems" aria-label="Must be fixed"><h3>Must be fixed ({wrong.length})</h3><ul>{wrong.map((p) => <li key={p}>{p}</li>)}</ul></section>}
      {isGood && <>
        <section aria-label="Suggestions">
          <h3>Suggestions</h3>
          <ul className="import-hints">
            {notes.map((n) => <li key={n}>{n}</li>)}
            {hintsFor(draft).map((h) => <li key={h.text}>{h.text} <button type="button" className="button" onClick={() => { const next = applyFix(draft, h.fix); setText(importText(next.name, next.steps, next.roles, next.lead)) }}>{h.button}</button></li>)}
            {notes.length === 0 && hintsFor(draft).length === 0 && <li>EverTower’s own check found nothing to improve.</li>}
            {advice !== null && advice !== 'asking' && (advice.suggestions.length > 0 ? advice.suggestions : ['The AI found nothing to improve.']).map((s) => <li key={s}>{s}</li>)}
          </ul>
          {state.ai && <div className="flow-row"><button type="button" className="button" disabled={advice === 'asking'} onClick={() => void review()}>{advice === 'asking' ? 'Asking…' : 'Ask an AI for suggestions'}</button><small>Sends this text, and the names and descriptions of your roles, to the AI provider of {TOOL_NAMES[state.ai]}.</small></div>}
        </section>
        {draft.roles.length > 0 && <section aria-label="Roles in the file">
          <h3>Roles in the file ({draft.roles.length})</h3>
          <ul className="import-roles">{draft.roles.map((r) => choices[r.name] && (
            <ImportRole key={r.name} role={r} choice={choices[r.name]!} goesInto={mergedInto(r.name, choices)} roles={roles} ai={state.ai}
              others={draft.roles.filter((o) => o.name !== r.name && choices[o.name]?.action !== 'merge' && (mergedInto(o.name, choices) ?? r.name) === r.name)}
              steps={draft.steps.flatMap((s, i) => (s.role === r.name ? [i + 1] : []))}
              onChange={(next) => setChoices((before) => ({ ...before, [r.name]: { ...next, basis: JSON.stringify(r) } }))} />
          ))}</ul>
        </section>}
        <section aria-label="Steps">
          <h3>Steps</h3>
          <ol className="import-steps">{(outcome?.steps ?? draft.steps).map((s, i) => <li key={i}><b>{s.role}</b> {s.task}</li>)}</ol>
          {outcome?.steps.length === 0 && <p className="error">No step is left. Keep at least one role.</p>}
        </section>
        <label htmlFor="import-project">For the project</label>
        <Dropdown id="import-project" value={repo} options={projects.map((p) => ({ value: p, label: p }))} onChange={setRepo} />
        {undecided.length > 0 && <p className="hint">Still to decide: {undecided.map((r) => r.name).join(', ')}.</p>}
      </>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button type="button" onClick={onCancel}>Cancel</button>
        <button type="submit" className="primary" disabled={busy || !outcome || outcome.steps.length === 0 || !projects.includes(repo)}>{saves > 0 ? `Save ${saves} role${saves > 1 ? 's' : ''} and check the steps` : 'Check the steps'}</button>
      </div>
    </form>
  )
}
