import { useState } from 'react'
import type { Person, RoleUpdate } from '../shared/types.ts'
import { send } from './api.ts'
import { ObstacleBox } from './Obstacle.tsx'

export const RoleChanged = () => <span className="status role-changed">Role file changed</span>

/** What someone may use, in words. */
export const toolsText = (tools: string[] | null) => (tools === null ? 'Every tool' : tools.join(', ') || 'No tools')

function Tools({ update: { isFirst, tools, toolsBefore } }: { update: RoleUpdate }) {
  if (isFirst) return <p><b>May use:</b> {toolsText(tools)}</p>
  if (tools === null) return toolsBefore === null ? null : <p className="error"><b>May now use every tool.</b> Before: {toolsText(toolsBefore)}</p>
  const more = toolsBefore === null ? [] : tools.filter((t) => !toolsBefore.includes(t))
  const fewer = toolsBefore?.filter((t) => !tools.includes(t)) ?? []
  return (
    <>
      {toolsBefore === null && <p>{`May now only use: ${toolsText(tools)}`}</p>}
      {more.length > 0 && <p className="error">{`May now also use: ${more.join(', ')}`}</p>}
      {fewer.length > 0 && <p>{`May no longer use: ${fewer.join(', ')}`}</p>}
    </>
  )
}

/** A role file that says something else than what the user approved. The old version stays until they say so. */
export function RoleChange({ person, update, onSaved }: { person: Person; update: RoleUpdate; onSaved: () => Promise<void> }) {
  const { print, isFirst, path, pathBefore, lines, obstacle } = update
  const [error, setError] = useState<string | null>(null)
  const use = () => {
    setError(null)
    send('POST', `/api/people/${person.id}/role-version`, { print }).then(onSaved).catch((e: Error) => setError(e.message))
  }
  return (
    <section className="role-change" aria-label="Changed role">
      <h2>{isFirst ? 'Approve the role' : 'The role file has changed'}</h2>
      <p>{isFirst ? `${person.name} gets these instructions once you approve them.` : `${person.name} keeps the old version until you approve this one. If you didn’t change the file, find out who did.`}</p>
      <p>{!isFirst && pathBefore !== path ? 'Now from another file: ' : 'File: '}<code>{path}</code></p>
      <Tools update={update} />
      {lines.length > 0 && <pre>{lines.map(({ added, text }, i) => (added ? <ins key={i}>{text || ' '}</ins> : <del key={i}>{text || ' '}</del>))}</pre>}
      {obstacle && <ObstacleBox obstacle={obstacle} />}
      <button type="button" className="button" disabled={obstacle !== null} onClick={use}>{isFirst ? 'Use this version' : 'Use the new version'}</button>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  )
}
