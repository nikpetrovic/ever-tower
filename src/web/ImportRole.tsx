import { useEffect, useRef, useState } from 'react'
import { ACTION_TEXT, canBeReplaced, canBeUsed, combined, fileRoleOf, inFile } from '../shared/importChoices.ts'
import type { Action, Choice } from '../shared/importChoices.ts'
import { similarTo } from '../shared/imports.ts'
import type { RoleContent } from '../shared/imports.ts'
import type { Tool } from '../shared/tools.ts'
import type { Role } from '../shared/types.ts'
import { loadRoleDetails } from './api.ts'
import { Dropdown } from './Dropdown.tsx'
import { MergeFields } from './MergeFields.tsx'
import { roleOption, tintOf } from './PersonWindow.tsx'
import { Changes, RoleFields, UsedBy } from './RoleFields.tsx'
import { RoleIcon } from './RoleIcon.tsx'

interface Props { role: RoleContent; /** Of the same file. */ others: RoleContent[]; steps: number[]; choice: Choice; /** It becomes part of this one. */ goesInto: string | null; roles: Role[]; ai: Tool | null; onChange: (choice: Choice) => void }

/** One role of the file, and what happens to it. */
export function ImportRole({ role, others, steps, choice, goesInto, roles, ai, onChange }: Props) {
  const [error, setError] = useState<string | null>(null)
  const { action, target, content, details } = choice
  const similar = similarTo(role, canBeUsed(roles))
  const possible = action === 'replace' ? canBeReplaced(roles) : canBeUsed(roles)
  const options = [...possible.map((r) => ({ ...roleOption(r.name), value: r.id })), ...(action === 'merge' ? others.map((o) => ({ ...roleOption(o.name), value: inFile(o.name), note: 'from this file' })) : [])]
  const wanted = useRef('')
  const aim = async (next: Action, id: string | null) => {
    wanted.current = `${next} ${id}`
    setError(null)
    const start: Choice = { ...choice, action: next, target: id, content: role, details: null, into: 'new', contradictions: [] }
    const other = others.find((o) => o.name === fileRoleOf(id))
    onChange(next === 'merge' && other ? { ...start, content: combined(role, other) } : start)
    if (id === null || other || (next !== 'replace' && next !== 'merge')) return
    try {
      const found = await loadRoleDetails(id)
      if (wanted.current === `${next} ${id}`) onChange({ ...start, details: found, ...(next === 'merge' && { content: combined(role, found) }) })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  useEffect(() => () => { wanted.current = '' }, [])
  const choose = (next: Action) => {
    const list = next === 'replace' ? canBeReplaced(roles) : canBeUsed(roles)
    void aim(next, next === 'create' || next === 'leave' ? null : list.find((r) => r.id === (target ?? similar?.role.id))?.id ?? null)
  }
  const actions = (Object.keys(ACTION_TEXT) as Action[]).filter((a) => a !== 'replace' || canBeReplaced(roles).length > 0)
  const other = others.find((o) => o.name === fileRoleOf(target)) ?? details
  return (
    <li className={`import-role ${tintOf(role.name)}`} aria-label={role.name}>
      <div className="import-head">
        <span className="role-badge"><RoleIcon role={role.name} size={24} /></span>
        <div><b>{role.name}</b><small>{steps.length > 0 ? `Step ${steps.join(', ')}` : 'In no step'}{role.description && `. ${role.description}`}</small></div>
      </div>
      {goesInto ? <p className="role">Becomes part of the merged role below “{goesInto}”.</p> : <>
        <div className="flow-row">
          <Dropdown label={`What to do with ${role.name}`} value={action} options={actions.map((a) => ({ value: a, label: ACTION_TEXT[a] }))} onChange={(a) => choose(a as Action)} />
          {(action === 'use' || action === 'replace' || action === 'merge') && <Dropdown label={`Role for ${role.name}`} placeholder="Choose a role" value={target ?? ''} options={options} onChange={(id) => void aim(action, id)} />}
        </div>
        {similar && action === 'use' && target === similar.role.id && <p className="hint">Suggested because you already have “{similar.role.name}”. {similar.why} The instructions from the file aren’t used then.</p>}
        {action === 'create' && <RoleFields content={content} onChange={(next) => onChange({ ...choice, content: next })} />}
        {action === 'replace' && details && <><RoleFields content={content} canRename={false} onChange={(next) => onChange({ ...choice, content: next })} /><Changes before={details.instructions} after={content.instructions} /><UsedBy details={details} /></>}
        {action === 'merge' && other && <MergeFields key={target} a={role} b={other} details={details} ai={ai} result={choice} onChange={(result) => onChange({ ...choice, ...result })} />}
        {action === 'use' && <details><summary>Show the instructions in the file</summary><pre>{role.instructions}</pre></details>}
        {error && <p className="error" role="alert">{error}</p>}
      </>}
    </li>
  )
}
