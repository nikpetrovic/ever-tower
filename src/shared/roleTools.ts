import type { Tool } from './tools.ts'
import type { Place, Role } from './types.ts'

/** Whether agents in a tool can have a role: "setup" when that needs `npm run setup` first. */
export interface RoleTool { tool: Tool; state: 'ready' | 'setup' | 'no'; note?: string }

const isThere = ({ state }: Place) => state !== 'missing' && state !== 'noProgram'

/** For every tool on this computer. Without places, Claude Code is taken for granted. */
export function toolsFor(role: Role, places: Place[] = [{ tool: 'claude', dir: '', state: 'ready' }]): RoleTool[] {
  if (role.file === null) return []
  return places.filter(isThere).map(({ tool, state }) => {
    const needsAddOn = state === 'noAddOn' || state === 'oldAddOn'
    if (tool === 'copilot' && role.file !== undefined) {
      const { state: own = 'no', note } = role.copilot ?? {}
      return { tool, state: own === 'ready' && needsAddOn ? 'setup' : own, ...(note && { note }) }
    }
    return { tool, state: needsAddOn || (tool === 'claude' && role.needsSetup) ? 'setup' : 'ready' }
  })
}

export type Readiness = 'ready' | 'needsInstructions' | 'needsSetup' | 'noTool'
/** One tool is enough. */
export function readinessOf(role: Role, places?: Place[]): Readiness {
  if (role.file === undefined) return 'ready'
  if (role.file === null) return 'needsInstructions'
  const states = toolsFor(role, places).map((t) => t.state)
  return states.includes('ready') ? 'ready' : states.includes('setup') ? 'needsSetup' : 'noTool'
}
