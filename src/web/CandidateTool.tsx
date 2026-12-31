import { TOOL_NAMES, TOOLS } from '../shared/tools.ts'
import type { Tool } from '../shared/tools.ts'
import type { MeetingPlace, Obstacle, Place, RunningAgent } from '../shared/types.ts'
import type { Option } from './Dropdown.tsx'
import { Dropdown } from './Dropdown.tsx'
import { Command } from './Obstacle.tsx'

/** Someone can be met in these. */
export type MeetingTool = Exclude<Tool, 'copilot'>

const setup = (tool: Tool, reason: string): Obstacle => ({ reason, ways: [{ title: 'Run the setup', steps: [{ text: 'Run this in the ever-tower folder. This window then continues by itself.', command: 'npm run setup' }, ...(tool === 'pi' ? [{ text: 'Type /reload in every pi session that is already open.' }] : [])] }] })

/** Why nobody can be met in this tool on this computer now, or null. */
export function toolObstacle(tool: Tool, places: Place[] | undefined): Obstacle | null {
  if (tool === 'copilot') return { reason: 'EverTower can’t start a conversation with a candidate in GitHub Copilot yet.', ways: [{ title: 'Add an agent from Copilot directly', steps: [{ text: 'Start Copilot in the project. The agent then appears in the menu, where you can add it with a role.' }] }] }
  if (!places) return null
  const state = places.find((p) => p.tool === tool)?.state
  if (state === 'ready') return null
  if (tool === 'claude') return { reason: state === 'noProgram' ? 'Claude Code isn’t installed, or the terminal that started EverTower can’t find it.' : 'Claude Code doesn’t answer at the moment. EverTower keeps trying.', ways: [] }
  if (state === 'noAddOn') return setup(tool, 'pi needs EverTower’s add-on.')
  if (state === 'oldAddOn') return setup(tool, 'EverTower’s add-on for pi is out of date.')
  return { reason: state === 'noAnswer' ? 'EverTower can’t look into the folder of pi at the moment.' : 'EverTower doesn’t find pi on this computer.', ways: [{ title: 'Use pi', steps: [{ text: 'Install pi and start it once. If it keeps its files elsewhere, choose that folder under “Agents on this computer” in the menu.' }] }] }
}

/** The first one that works. */
export const usualTool = (places: Place[] | undefined): MeetingTool => (toolObstacle('claude', places) && !toolObstacle('pi', places) ? 'pi' : 'claude')

export const toolOptions = (places: Place[] | undefined): Option[] =>
  TOOLS.map((tool) => ({ value: tool, label: TOOL_NAMES[tool], note: toolObstacle(tool, places) ? 'not possible yet' : tool === 'pi' ? 'in your own terminal' : undefined }))

/** The user opens pi, so that they always see it and can end it. */
export function PiSessionChoice({ place, sessions, chosen, onChoose }: { place: MeetingPlace; sessions: RunningAgent[]; chosen: string | undefined; onChoose: (sessionId: string) => void }) {
  return (
    <div className="pi-session">
      <p>{sessions.length === 0 ? 'Run this in a new terminal window:' : 'To open another one, run this in a new terminal window:'}</p>
      <Command text={place.command} />
      {sessions.length === 0
        ? <p role="status"><b>Waiting for pi</b> <span className="dots" aria-hidden="true"><i /><i /><i /></span> <span className="role">This window continues by itself.</span></p>
        : <>
          <label htmlFor="candidate-session">pi session</label>
          <Dropdown id="candidate-session" value={chosen ?? ''} options={sessions.map((s) => ({ value: s.sessionId, label: s.name, note: s.sessionId.slice(-4) }))} onChange={onChoose} />
        </>}
      <p className="hint">Until you click “Start the conversation”, this session can do everything pi normally can, so don’t give it work before. Its messages can cost money, depending on the provider you use in pi. Closing the terminal ends the agent.</p>
    </div>
  )
}
