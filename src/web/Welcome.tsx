import { TOOL_NAMES } from '../shared/tools.ts'
import type { Place, RunningAgent } from '../shared/types.ts'
import { StatusTag } from './Consoles.tsx'
import { PlaceList } from './Places.tsx'

/** What the page shows as long as there is nobody: which sessions can be connected right away, and where EverTower looks for them. */
export function Welcome({ running, places, onConnect }: { running: RunningAgent[]; places: Place[]; onConnect: (agent: RunningAgent) => void }) {
  return (
    <section className="welcome">
      <p>EverTower shows what your AI agents say to each other and to you, and lets you answer them here. Connect your first agent to begin.</p>
      <h2>Agents running on this computer</h2>
      {running.length === 0
        ? <p>EverTower doesn’t see an open session yet. Start an agent in a terminal, in one of your projects. It appears here by itself.</p>
        : (
          <ul className="sessions" aria-label="Open sessions">
            {running.map((r) => (
              <li key={r.sessionId}>
                <span><b>{r.name}</b><small>{r.project} ({TOOL_NAMES[r.tool ?? 'claude']})</small></span>
                <StatusTag status={r.status} />
                <button type="button" className="new-agents" aria-label={`Connect ${r.name}`} onClick={() => onConnect(r)}>Connect</button>
              </li>
            ))}
          </ul>
        )}
      {places.length > 0 && <><h2>Is one missing?</h2><PlaceList places={places} /></>}
      <p className="hint">Copilot inside VS Code can’t be connected, only the program <code>copilot</code> in a terminal. More is in the <a href="/guide/index.html" target="_blank" title="Opens in a new tab">installation guide</a>.</p>
    </section>
  )
}
