import { useCallback, useEffect, useRef, useState } from 'react'
import { TOOL_NAMES } from '../shared/tools.ts'
import type { FolderKind } from '../shared/tools.ts'
import type { FolderList } from '../shared/types.ts'
import { loadFolders } from './api.ts'

interface Props { tool: FolderKind; /** Where to begin. */ from: string; busy: boolean; onChoose: (dir: string) => void; onCancel: () => void }

/** Every folder above, from the top, with its full path. */
export function pathParts(dir: string): { name: string; dir: string }[] {
  const names = dir.split('/').filter(Boolean)
  return [{ name: 'Computer', dir: '/' }, ...names.map((name, i) => ({ name, dir: `/${names.slice(0, i + 1).join('/')}` }))]
}

/** Folders to click through, until the right one is open. */
export function FolderChoice({ tool, from, busy, onChoose, onCancel }: Props) {
  const owner = tool === 'roles' ? 'your own roles' : tool === 'workflows' ? 'your workflows' : tool === 'project' ? 'a project' : TOOL_NAMES[tool]
  const [list, setList] = useState<FolderList | null>(null)
  const [error, setError] = useState<string | null>(null)
  /** The folder the user has clicked last. A late answer for another one doesn't count. */
  const wanted = useRef('')
  const open = useCallback(async (dir: string) => {
    wanted.current = dir
    setError(null)
    try {
      const next = await loadFolders(tool, dir)
      if (wanted.current === dir) setList(next)
    } catch (e) {
      if (wanted.current === dir) setError(e instanceof Error ? e.message : String(e))
    }
  }, [tool])
  useEffect(() => { void open(from) }, [open, from])
  const parts = list ? pathParts(list.dir) : []
  return (
    <div className="folder-choice" role="group" aria-label={`Folder of ${owner}`}>
      <nav aria-label="Path">{parts.map((p, i) => <button key={p.dir} type="button" className="quiet" aria-current={i === parts.length - 1 || undefined} onClick={() => void open(p.dir)}>{p.name}</button>)}</nav>
      {error && <p className="error" role="alert">{error}</p>}
      {list && (
        <ul key={list.dir} aria-label="Folders">
          {list.folders.map(({ name, fits }) => (
            <li key={name}><button type="button" className={fits ? 'entry fits' : 'entry'} onClick={() => void open(`${list.dir === '/' ? '' : list.dir}/${name}`)}><span aria-hidden="true">📁</span><span>{name}</span>{fits && <small>{tool === 'project' ? 'project' : `${owner} is here`}</small>}</button></li>
          ))}
          {list.folders.length === 0 && <li className="role">No folders in here</li>}
        </ul>
      )}
      {list?.problem && <p className="role">{list.problem}</p>}
      <div className="where">
        <button type="button" className="new-agents" disabled={busy || !list || list.problem !== null} onClick={() => onChoose(list!.dir)}>Use this folder</button>
        <button type="button" className="quiet" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  )
}
