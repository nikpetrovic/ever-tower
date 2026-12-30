import { useState } from 'react'
import { TOOL_NAMES } from '../shared/tools.ts'
import type { Place } from '../shared/types.ts'
import { chooseFolder } from './api.ts'
import { Modal } from './Modal.tsx'

const SETUP = 'npm run setup'
const RELOAD: Readonly<Record<Place['tool'], string>> = { claude: '', pi: 'type /reload in every open pi session', copilot: 'restart Copilot and allow the extension “ever-tower”' }

/** What is missing before the agents of a tool can be seen, or null. */
export function needsSetup({ state, unreached }: Place): boolean {
  return state === 'oldAddOn' || (unreached === true && state !== 'noAnswer')
}

function Finding({ place: { tool, state, unreached } }: { place: Place }) {
  const name = TOOL_NAMES[tool]
  const running = unreached && `${name} is running, but EverTower can’t see its sessions yet. `
  if (state === 'ready') return unreached ? <p>{running}The add-on is there, so {RELOAD[tool]}.</p> : <p>Ready. Open sessions appear by themselves.</p>
  if (state === 'noProgram') return <p>Claude Code isn’t installed, or the terminal that started EverTower can’t find it.</p>
  if (state === 'noAnswer') return <p>{name} doesn’t answer at the moment. EverTower keeps trying.</p>
  if (state === 'missing') return <p>{running}This folder doesn’t exist. Choose the right one if you use {name}.</p>
  return (
    <>
      <p>{running}{state === 'oldAddOn' ? 'EverTower’s add-on is out of date.' : `${name} needs EverTower’s add-on.`} Run this in the <code>ever-tower</code> folder, then {RELOAD[tool]}:</p>
      <pre><code>{SETUP}</code></pre>
    </>
  )
}

function PlaceRow({ place }: { place: Place }) {
  const { tool, dir } = place
  const [typed, setTyped] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<{ text: string; isError: boolean } | null>(null)
  const save = async () => {
    setBusy(true)
    setSaid(null)
    try {
      const { restarts } = await chooseFolder(tool, typed!)
      setTyped(null)
      setSaid({ text: restarts ? 'Saved. EverTower restarts and looks there.' : 'Saved. Restart EverTower, so that it looks there.', isError: false })
    } catch (e) {
      setSaid({ text: e instanceof Error ? e.message : String(e), isError: true })
    } finally {
      setBusy(false)
    }
  }
  return (
    <li aria-label={TOOL_NAMES[tool]}>
      <h3>{TOOL_NAMES[tool]}</h3>
      <Finding place={place} />
      {typed === null
        ? <p className="where">Looks in <code>{dir}</code> <button type="button" className="quiet" aria-label={`Change the folder of ${TOOL_NAMES[tool]}`} onClick={() => setTyped(dir)}>Change folder</button></p>
        : (
          <form className="where" onSubmit={(e) => { e.preventDefault(); void save() }}>
            <input type="text" aria-label={`Folder of ${TOOL_NAMES[tool]}`} value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus spellCheck={false} />
            <button type="submit" className="new-agents" disabled={busy || typed.trim() === ''}>Use this folder</button>
            <button type="button" className="quiet" onClick={() => { setTyped(null); setSaid(null) }}>Cancel</button>
          </form>
        )}
      {said && <p className={said.isError ? 'error' : 'role'} role={said.isError ? 'alert' : 'status'}>{said.text}</p>}
    </li>
  )
}

/** Where EverTower looks for agents, for every tool. */
export const PlaceList = ({ places }: { places: Place[] }) => <ul className="places" aria-label="Where EverTower looks">{places.map((p) => <PlaceRow key={p.tool} place={p} />)}</ul>

export function PlacesDialog({ places, onClose }: { places: Place[]; onClose: () => void }) {
  return (
    <Modal label="Agents on this computer" className="dialog" onClose={onClose}>
      <h1>Agents on this computer</h1>
      <PlaceList places={places} />
      <p className="hint">Copilot inside VS Code can’t be connected, only the program <code>copilot</code> in a terminal.</p>
      <div className="actions"><button type="button" onClick={onClose}>Close</button></div>
    </Modal>
  )
}
