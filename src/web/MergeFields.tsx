import { useState } from 'react'
import type { RoleContent, RoleDetails } from '../shared/imports.ts'
import { TOOL_NAMES } from '../shared/tools.ts'
import type { Tool } from '../shared/tools.ts'
import { mergeRoles } from './api.ts'
import { Changes, RoleFields, UsedBy } from './RoleFields.tsx'

export interface MergeResult { content: RoleContent; into: 'new' | 'existing'; contradictions: string[] }
interface Props { a: RoleContent; b: RoleContent; /** When it is an existing role. */ details: RoleDetails | null; result: MergeResult; ai: Tool | null; onChange: (result: MergeResult) => void }

/** Two roles become one. The user sees both beside the result. */
export function MergeFields({ a, b, details, result, ai, onChange }: Props) {
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<{ text: string; isError: boolean } | null>(null)
  const { content, into, contradictions } = result
  const combine = async () => {
    setBusy(true)
    setSaid(null)
    try {
      const { instructions, contradictions: found, by } = await mergeRoles(a, b)
      onChange({ ...result, content: { ...content, instructions }, contradictions: found })
      setSaid({ text: `Combined with ${by ? TOOL_NAMES[by] : 'AI'}. Please read the result before you save it.`, isError: false })
    } catch (e) {
      setSaid({ text: e instanceof Error ? e.message : String(e), isError: true })
    } finally {
      setBusy(false)
    }
  }
  const missing = [...new Set([...(a.tools ?? []), ...(b.tools ?? [])])].filter((t) => content.tools !== null && !content.tools.includes(t))
  return (
    <div className="merge">
      <div className="merge-sources">
        {[a, b].map((r, i) => <details key={i}><summary>{r.name}</summary><pre>{r.instructions}</pre></details>)}
      </div>
      <div className="flow-row">
        {ai && <button type="button" className="button" disabled={busy} onClick={() => void combine()}>{busy ? 'Combining…' : 'Combine with AI'}</button>}
        <small>{ai ? `Sends both instructions to the AI provider of ${TOOL_NAMES[ai]}. Without it, both texts are below each other for you to edit.` : 'Both texts are below each other for you to edit.'}</small>
      </div>
      {said && <p className={said.isError ? 'error' : 'role'} role={said.isError ? 'alert' : 'status'}>{said.text}</p>}
      {contradictions.length > 0 && <div className="obstacle"><p><b>Where they contradict each other</b></p><ul>{contradictions.map((c) => <li key={c}>{c}</li>)}</ul></div>}
      {details?.canChange && (
        <fieldset className="covers">
          <legend>Save as</legend>
          <label className="check"><input type="radio" checked={into === 'new'} onChange={() => onChange({ ...result, into: 'new' })} /> A new role. Both others stay as they are.</label>
          <label className="check"><input type="radio" checked={into === 'existing'} onChange={() => onChange({ ...result, into: 'existing' })} /> My role “{details.name}”</label>
        </fieldset>
      )}
      <RoleFields content={content} canRename={into === 'new'} onChange={(next) => onChange({ ...result, content: next })} />
      {missing.length > 0 && <p className="hint">Only one of them may use {missing.join(', ')}. Choose it above if the merged role needs it.</p>}
      {into === 'existing' && details && <><Changes before={details.instructions} after={content.instructions} /><UsedBy details={details} /></>}
    </div>
  )
}
