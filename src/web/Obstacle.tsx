import type { Obstacle } from '../shared/types.ts'
import { CopyButton } from './Consoles.tsx'

/** Why something doesn't work, and every way out of it, step by step. */
export function ObstacleBox({ obstacle: { reason, ways } }: { obstacle: Obstacle }) {
  return (
    <div className="obstacle" role="status">
      <p><b>{reason}</b></p>
      {ways.map(({ title, steps }) => (
        <section key={title}>
          <h3>{title}</h3>
          <ol>
            {steps.map(({ text, command }) => <li key={text}>{text}{command && <Command text={command} />}</li>)}
          </ol>
        </section>
      ))}
    </div>
  )
}

/** Something to run in a terminal. */
export const Command = ({ text }: { text: string }) => <div className="command"><code>{text}</code> <CopyButton text={text} /></div>

export const Lost = () => <span className="status role-off">Can’t come back</span>

export const RoleOff = () => <span className="status role-off">Role not active</span>
