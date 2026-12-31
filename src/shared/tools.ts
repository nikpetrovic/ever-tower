/** The programs agents work in. EverTower only starts Claude Code; the user starts the others. */
export type OtherTool = 'pi' | 'copilot'
export type Tool = 'claude' | OtherTool
/** What the user can choose a folder for. */
export type FolderKind = Tool | 'roles' | 'workflows' | 'project'

export const TOOL_NAMES: Readonly<Record<Tool, string>> = { claude: 'Claude Code', pi: 'pi', copilot: 'GitHub Copilot' }
export const TOOLS = Object.keys(TOOL_NAMES) as Tool[]

/** The command that opens an earlier session again, in its folder. */
export const resumeCommand = (tool: Tool, sessionId: string): string =>
  ({ claude: `claude --resume ${sessionId}`, pi: `pi --session ${sessionId}`, copilot: `copilot --resume ${sessionId}` })[tool]
