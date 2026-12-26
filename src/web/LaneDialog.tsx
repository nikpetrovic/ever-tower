import { jobOf } from '../shared/profile.ts'
import type { Person } from '../shared/types.ts'
import type { LanePlan } from './lanes.ts'
import { Modal } from './Modal.tsx'
import { Face } from './people.tsx'

interface Props { people: Person[]; plan: LanePlan; onOwnLane: (id: string) => void; onOthers: (id: string) => void; onToggleOthers: () => void; onClose: () => void; /** Names the agents this conversation leaves out. */ missing: React.ReactNode }

/** Every choice changes the lanes at once. */
export function LaneDialog({ people, plan: { shown, others }, onOwnLane, onOthers, onToggleOthers, onClose, missing }: Props) {
  return (
    <Modal label="Choose lanes" className="dialog" onClose={onClose}>
      <h1>Choose lanes</h1>
      <p>Give an agent an own lane, or put them into “Others”. At least one agent keeps a lane.</p>
      {missing}
      <ul className="agents">
        {people.map((p) => {
          const isShown = shown.includes(p)
          return (
            <li key={p.id} className="lane-choice">
              <Face person={p} size={36} />
              <span><b>{p.name}</b><small>{jobOf(p)}</small></span>
              <div className="views" role="group" aria-label={p.name}>
                <button type="button" aria-pressed={isShown} onClick={() => { if (!isShown) onOwnLane(p.id) }}>Own lane</button>
                <button type="button" aria-pressed={!isShown && others} disabled={isShown && shown.length === 1} onClick={() => onOthers(p.id)}>Others</button>
              </div>
            </li>
          )
        })}
        <li>
          <label>
            <input type="checkbox" checked={others} onChange={onToggleOthers} />
            <span><b>Show “Others”</b><small>One lane for all agents without their own, and for sessions of other projects. Without it, their messages are hidden.</small></span>
          </label>
        </li>
      </ul>
      <div className="actions"><button type="button" className="primary" onClick={onClose}>Done</button></div>
    </Modal>
  )
}
