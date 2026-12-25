import type { Person } from '../shared/types.ts'
import type { LanePlan } from './lanes.ts'
import { Modal } from './Modal.tsx'
import { Face } from './people.tsx'

interface Props { people: Person[]; plan: LanePlan; onToggle: (id: string) => void; onToggleOthers: () => void; onClose: () => void }

/** Every tick changes the lanes at once. */
export function LaneDialog({ people, plan: { shown, others }, onToggle, onToggleOthers, onClose }: Props) {
  return (
    <Modal label="Choose lanes" className="dialog" onClose={onClose}>
      <h1>Choose lanes</h1>
      <p>Everyone you tick gets a lane. At least one agent keeps a lane.</p>
      <ul className="agents">
        {people.map((p) => {
          const isShown = shown.includes(p)
          return (
            <li key={p.id}>
              <label>
                <input type="checkbox" checked={isShown} disabled={isShown && shown.length === 1} onChange={() => onToggle(p.id)} />
                <Face person={p} size={36} />
                <span><b>{p.name}</b><small>{p.repo} {p.role}</small></span>
              </label>
            </li>
          )
        })}
        <li>
          <label>
            <input type="checkbox" checked={others} onChange={onToggleOthers} />
            <span><b>Others</b><small>One lane for all agents without their own, and for sessions of other projects</small></span>
          </label>
        </li>
      </ul>
      <div className="actions"><button type="button" className="primary" onClick={onClose}>Done</button></div>
    </Modal>
  )
}
