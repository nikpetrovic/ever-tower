import type { ReactNode } from 'react'
import type { Needed } from '../shared/needed.ts'

/** What an agent can't go on without, and what the user has to do for it. */
export function NeededCard({ needed: { what, why, where, steps }, children }: { needed: Needed; /** Shows a text with its formatting, and with likely secrets covered. */ children: (text: string) => ReactNode }) {
  return (
    <section className="needed-card" aria-label="Only you can provide this">
      <header>
        <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="5.2" cy="8" r="2.7" /><path d="M7.9 8h6M11.6 8v2.6M13.9 8v1.8" /></svg>
        <span>Only you can provide this</span>
      </header>
      <div className="card-title">{children(what)}</div>
      {why && <div className="needed-why">{children(why)}</div>}
      <h5>What to do</h5>
      <ol>{steps.map((s, i) => <li key={i}>{children(s)}</li>)}</ol>
      {where && <><h5>Where it belongs</h5>{children(where)}</>}
      <p>Never send a key or password in a message. It belongs only in that place.</p>
    </section>
  )
}
