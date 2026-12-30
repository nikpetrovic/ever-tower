import { useState } from 'react'
import type { FormEvent } from 'react'
import { groupPlace } from '../shared/groups.ts'
import type { GroupState } from '../shared/groups.ts'
import type { Person } from '../shared/types.ts'
import { send } from './api.ts'
import { Modal } from './Modal.tsx'
import { Command } from './Obstacle.tsx'
import { Face } from './people.tsx'

const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

function Editor({ group, projects, onCancel, onSaved }: { group: GroupState | null; projects: string[]; onCancel: () => void; onSaved: () => void }) {
  const [typedName, setName] = useState(group?.name ?? null)
  const [chosen, setChosen] = useState<string[]>(group?.projects ?? [])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const name = typedName ?? chosen.join(' and ').slice(0, 60)
  const save = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      await send(group ? 'PUT' : 'POST', group ? `/api/groups/${encodeURIComponent(group.id)}` : '/api/groups', { name, projects: chosen })
      onSaved()
    } catch (e) {
      setError(messageOf(e))
      setBusy(false)
    }
  }
  return (
    <form className="flow-editor task-editor" onSubmit={(e) => void save(e)}>
      <h2>{group ? 'Edit the group' : 'Connect projects'}</h2>
      <fieldset className="covers">
        <legend>Projects</legend>
        {[...new Set([...projects, ...chosen])].map((p) => <label key={p}><input type="checkbox" checked={chosen.includes(p)} onChange={() => setChosen(chosen.includes(p) ? chosen.filter((c) => c !== p) : [...chosen, p])} /> {p}</label>)}
      </fieldset>
      <label htmlFor="group-name">Name</label>
      <input id="group-name" type="text" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button type="button" onClick={onCancel}>Cancel</button>
        <button type="submit" className="primary" disabled={busy || chosen.length < 2 || !name.trim()}>Save</button>
      </div>
    </form>
  )
}

interface Props { groups: GroupState[]; projects: string[]; people: Person[]; onClose: () => void; onSaved: () => Promise<void>; onLiaison: (group: GroupState) => void; onPerson: (id: string) => void }

/** Which projects may look into each other and ask for changes. */
export function GroupsDialog({ groups, projects, people, onClose, onSaved, onLiaison, onPerson }: Props) {
  const [chosen, setChosen] = useState<string | null>(null)
  const [editing, setEditing] = useState<'new' | 'edit' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const group = groups.find((g) => g.id === chosen) ?? groups[0]
  const liaison = group && people.find((p) => p.repo === groupPlace(group.id) && !p.former)
  const remove = async (id: string) => {
    setError(null)
    try {
      await send('DELETE', `/api/groups/${encodeURIComponent(id)}`)
      await onSaved()
    } catch (e) {
      setError(messageOf(e))
    }
  }
  const saved = () => { setEditing(null); void onSaved() }
  return (
    <Modal label="Connected projects" className="dialog role-window flow-window" onClose={onClose}>
      <header>
        <h1>Connected projects</h1>
        <p className="role">Their workers can look things up in each other’s code, and ask for changes.</p>
        <button type="button" className="button" onClick={onClose}>Done</button>
      </header>
      <div className="flow-panes">
        <nav className="flow-projects" aria-label="Groups">
          {groups.map((g) => <button key={g.id} type="button" className="entry" aria-pressed={g === group && editing !== 'new'} onClick={() => { setChosen(g.id); setEditing(null); setError(null) }}>{g.name}</button>)}
          {projects.length > 1 && <button type="button" className="entry new" onClick={() => setEditing('new')}>+ Connect projects</button>}
        </nav>
        <section className="flow-main" aria-label="Group">
          {editing ? <Editor key={editing} group={editing === 'edit' && group ? group : null} projects={projects} onCancel={() => setEditing(null)} onSaved={saved} />
            : !group ? <p className="hint">{projects.length > 1 ? 'No projects are connected yet. Connect some that depend on each other, such as an API and the website that uses it.' : 'Add agents of at least two projects first.'}</p> : <>
              <div className="flow-title">
                <h2>{group.name}</h2>
                <button type="button" className="button" onClick={() => setEditing('edit')}>Edit</button>
                <button type="button" className="quiet" onClick={() => void remove(group.id)}>Delete</button>
              </div>
              {error && <p className="error" role="alert">{error}</p>}
              <p className="role">{group.projects.join(', ')}</p>
              <section className="task-group">
                <h3>How it works</h3>
                <p>A worker looks up a question in the other project itself, and interrupts nobody. When something has to change there, it writes a request. You find it in <b>Tasks</b> as a draft of that project, and decide.</p>
                <p className="hint">Workers learn about it with your next message from EverTower.</p>
                <details>
                  <summary>If a worker may not read the other project</summary>
                  <p>Claude Code and Copilot ask you in the session the first time. To allow it at once, type this there:</p>
                  {Object.entries(group.paths).map(([project, path]) => <div key={project}><h4>To read {project}</h4><Command text={`/add-dir ${path}`} /></div>)}
                </details>
              </section>
              <section className="task-group">
                <h3>Shared liaison</h3>
                {liaison ? <button type="button" className="entry" onClick={() => onPerson(liaison.id)}><Face person={liaison} size={34} /><span>{liaison.name}<small>{liaison.candidate ? 'Candidate' : 'Compares the projects, and writes down what you agree on'}</small></span></button> : <>
                  <p>Only worth it while these projects change together for some time. It compares both sides and writes down what you agree on.</p>
                  <div className="flow-row group-add"><button type="button" className="button" onClick={() => onLiaison(group)}>Add shared liaison</button></div>
                </>}
              </section>
              {group.agreement && <section className="task-group" aria-label="Agreement">
                <h3>Agreement</h3>
                <p className="role">Written on {day.format(new Date(group.agreement.at))}. Saved in {group.folder}.</p>
                <pre className="agreement">{group.agreement.text}</pre>
              </section>}
            </>}
        </section>
      </div>
    </Modal>
  )
}
