import { TOOL_NAMES, TOOLS } from '../shared/tools.ts'
import type { OtherTool, Tool } from '../shared/tools.ts'
import type { Obstacle, Place, RunningAgent } from '../shared/types.ts'
import type { Option } from './Dropdown.tsx'
import { Dropdown } from './Dropdown.tsx'
import { Command } from './Obstacle.tsx'

const RELOAD: Readonly<Partial<Record<Tool, string>>> = { pi: 'Type /reload in every pi session that is already open.', copilot: 'Copilot sessions that are already open have to be started again.' }
const setup = (tool: Tool, reason: string): Obstacle => ({ reason, ways: [{ title: 'Run the setup', steps: [{ text: 'Run this in the ever-tower folder. This window then continues by itself.', command: 'npm run setup' }, ...(RELOAD[tool] ? [{ text: RELOAD[tool] }] : [])] }] })

/** Why nobody can be met in this tool on this computer now, or null. */
export function toolObstacle(tool: Tool, places: Place[] | undefined): Obstacle | null {
  if (!places) return null
  const state = places.find((p) => p.tool === tool)?.state
  if (state === 'ready') return null
  if (tool === 'claude') return { reason: state === 'noProgram' ? 'Claude Code isn’t installed, or the terminal that started EverTower can’t find it.' : 'Claude Code doesn’t answer at the moment. EverTower keeps trying.', ways: [] }
  const name = TOOL_NAMES[tool]
  if (state === 'noAddOn') return setup(tool, `${name} needs EverTower’s add-on.`)
  if (state === 'oldAddOn') return setup(tool, `EverTower’s add-on for ${name} is out of date.`)
  return { reason: state === 'noAnswer' ? `EverTower can’t look into the folder of ${name} at the moment.` : `EverTower doesn’t find ${name} on this computer.`, ways: [{ title: `Use ${name}`, steps: [{ text: `Install ${name} and start it once. If it keeps its files elsewhere, choose that folder under “Agents on this computer” in the menu.` }] }] }
}

/** The first one that works. */
export const usualTool = (places: Place[] | undefined): Tool => TOOLS.find((tool) => !toolObstacle(tool, places)) ?? 'claude'

export const toolOptions = (places: Place[] | undefined): Option[] =>
  TOOLS.map((tool) => ({ value: tool, label: TOOL_NAMES[tool], note: toolObstacle(tool, places) ? 'not possible yet' : tool === 'claude' ? undefined : 'in your own terminal' }))

/** The user opens the session, so that they always see it and can end it. */
export function SessionChoice({ tool, command, sessions, chosen, onChoose }: { tool: OtherTool; command: string; sessions: RunningAgent[]; chosen: string | undefined; onChoose: (sessionId: string) => void }) {
  const name = tool === 'pi' ? 'pi' : 'Copilot'
  return (
    <div className="pi-session">
      <p>{sessions.length === 0 ? 'Run this in a new terminal window:' : 'To open another one, run this in a new terminal window:'}</p>
      <Command text={command} />
      {sessions.length === 0
        ? <p role="status"><b>Waiting for {name}</b> <span className="dots" aria-hidden="true"><i /><i /><i /></span> <span className="role">This window continues by itself.</span></p>
        : <>
          <label htmlFor="candidate-session">{name} session</label>
          <Dropdown id="candidate-session" value={chosen ?? ''} options={sessions.map((s) => ({ value: s.sessionId, label: s.name, note: s.sessionId.slice(-4) }))} onChange={onChoose} />
        </>}
      {tool === 'pi'
        ? <p className="hint">Until you click “Start the conversation”, this session can do everything pi normally can, so don’t give it work before. Its messages can cost money, depending on the provider you use in pi. Closing the terminal ends the agent.</p>
        : <p className="hint">This command opens Copilot so that it can only read. If it asks whether to launch the extension “ever-tower”, allow it. When it needs your permission for something, it asks in its terminal. Closing the terminal ends the agent.</p>}
    </div>
  )
}
