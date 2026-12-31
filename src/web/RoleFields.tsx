import { useId } from 'react'
import { changedLines } from '../shared/diff.ts'
import { canChangeFiles, KNOWN_TOOLS } from '../shared/imports.ts'
import type { RoleContent, RoleDetails } from '../shared/imports.ts'
import { MAIL_TOOLS, mayWrite, ROLE_ACCESS, writesEverywhere } from '../shared/roles.ts'

const ABOUT_TOOLS: Record<(typeof KNOWN_TOOLS)[number], string> = { Read: 'open files', Grep: 'search in files', Glob: 'find files', WebSearch: 'search the web', WebFetch: 'open web pages', Edit: 'change files', Write: 'create files', Bash: 'run commands', SendMessage: 'write to other agents', ListAgents: 'see which agents are there' }

/** What a role may use. Those that can change something are marked. */
function ToolChoice({ tools, onChange }: { tools: string[] | null; onChange: (tools: string[] | null) => void }) {
  const all = [...KNOWN_TOOLS, ...(tools ?? []).filter((t) => !(KNOWN_TOOLS as readonly string[]).includes(t) && !MAIL_TOOLS.includes(t))]
  /** Every tool has its own name for writing to others. Together they are one choice. */
  const namesOf = (t: string) => (t === 'SendMessage' ? [t, ...MAIL_TOOLS] : [t])
  const toggled = (t: string, now: string[]) => (now.includes(t) ? now.filter((x) => !namesOf(t).includes(x)) : [...new Set([...now, ...namesOf(t)])])
  return (
    <fieldset className="tool-choice">
      <legend>May use</legend>
      <label className="check"><input type="checkbox" checked={tools === null} onChange={(e) => onChange(e.target.checked ? null : [...ROLE_ACCESS.read.tools])} /> Every tool</label>
      {tools !== null && <div className="tool-list">{all.map((t) => (
        <label key={t} className="check"><input type="checkbox" checked={tools.includes(t)} onChange={() => onChange(toggled(t, tools))} /> {t} {t in ABOUT_TOOLS && <small>{ABOUT_TOOLS[t as keyof typeof ABOUT_TOOLS]}</small>}</label>
      ))}</div>}
      {canChangeFiles(tools) && <p className="tool-warning">This role can change files{tools === null || tools.some((t) => t.startsWith('Bash')) ? ' and run commands' : ''}.</p>}
      {!writesEverywhere(tools) && <p className="hint">{mayWrite(tools) ? 'This role can’t write to agents in every tool. Switch SendMessage off and on again, and ListAgents on.' : 'This role can’t write to other agents. That needs SendMessage and ListAgents.'}</p>}
    </fieldset>
  )
}

/** Everything a role is made of. Without `canRename`, the name stays. */
export function RoleFields({ content, canRename = true, onChange }: { content: RoleContent; canRename?: boolean; onChange: (content: RoleContent) => void }) {
  const id = useId()
  return (
    <div className="role-fields">
      {canRename && <><label htmlFor={`${id}-name`}>Name</label><input id={`${id}-name`} type="text" value={content.name} maxLength={40} onChange={(e) => onChange({ ...content, name: e.target.value })} /></>}
      <label htmlFor={`${id}-about`}>Description</label>
      <textarea id={`${id}-about`} rows={2} value={content.description} maxLength={500} onChange={(e) => onChange({ ...content, description: e.target.value })} />
      <label htmlFor={`${id}-text`}>Instructions</label>
      <textarea id={`${id}-text`} rows={9} value={content.instructions} maxLength={20000} onChange={(e) => onChange({ ...content, instructions: e.target.value })} />
      <ToolChoice tools={content.tools} onChange={(tools) => onChange({ ...content, tools })} />
    </div>
  )
}

/** The lines that go and come. */
export function Changes({ before, after, title = 'What changes in the instructions' }: { before: string; after: string; title?: string }) {
  const lines = changedLines(before.trim(), after.trim())
  return (
    <details className="changes">
      <summary>{title}{lines.length === 0 && ': nothing'}</summary>
      {lines.length > 0 && <pre>{lines.map((l, i) => <span key={i} className={l.added ? 'line-added' : 'line-gone'}>{l.added ? '+ ' : '− '}{l.text}{'\n'}</span>)}</pre>}
    </details>
  )
}

/** Who gets the change too. */
export function UsedBy({ details: { name, people, workflows } }: { details: RoleDetails }) {
  const all = [...people, ...workflows.map((w) => `the workflow ${w}`)]
  return <p className="hint">{all.length > 0 ? `Changing “${name}” also changes it for ${new Intl.ListFormat('en').format(all)}.` : `Nobody else uses “${name}” at the moment.`} The version before is kept.</p>
}
