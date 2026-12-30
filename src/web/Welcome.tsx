import { TOOL_NAMES } from '../shared/tools.ts'
import type { RunningAgent } from '../shared/types.ts'
import { StatusTag } from './Consoles.tsx'

/** What the page shows as long as there is nobody: how to begin, and which sessions could be connected right away. */
export function Welcome({ running, onConnect }: { running: RunningAgent[]; onConnect: (agent: RunningAgent) => void }) {
  return (
    <section className="welcome">
      <p>EverTower shows what your AI agents say to each other and to you, and lets you answer them here. Connect your first agent to begin.</p>
      <h2>Agents running on this computer</h2>
      {running.length === 0
        ? <p>No agent is running at the moment. Open a terminal in one of your projects and start <code>claude</code>. It appears here by itself.</p>
        : (
          <ul aria-label="Open sessions">
            {running.map((r) => (
              <li key={r.sessionId}>
                <span><b>{r.name}</b><small>{r.project} ({TOOL_NAMES[r.tool ?? 'claude']})</small></span>
                <StatusTag status={r.status} />
                <button type="button" className="new-agents" aria-label={`Connect ${r.name}`} onClick={() => onConnect(r)}>Connect</button>
              </li>
            ))}
          </ul>
        )}
      <p className="hint">Agents in GitHub Copilot and pi need a small add-on first. The <a href="/guide/index.html" target="_blank" title="Opens in a new tab">installation guide</a> explains it.</p>
    </section>
  )
}
