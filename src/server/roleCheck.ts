import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { agentNameOf, includedNameOf, isSameRole } from '../shared/roles.ts'
import { resumeCommand } from '../shared/tools.ts'
import type { Tool } from '../shared/tools.ts'
import type { Obstacle, Way } from '../shared/types.ts'
import type { AgentFile } from './agentFiles.ts'
import type { PiRole } from './piLink.ts'

/** What is known about an open session, as far as it matters for a role. */
export interface SessionFacts {
  tool: Tool
  sessionId: string
  path: string
  project: string
  /** The agent it was started with. Null for none, undefined when that isn't known yet. */
  startedWith: string | null | undefined
  liaisonAgent?: string
  pi?: { /** False for an older add-on. */ takesRoles: boolean; tools: string[]; role: { name: string; print: string } | null }
}

const TOWER = resolve(import.meta.dirname, '../..')
const ADD_ON = resolve(import.meta.dirname, '../../pi/ever-tower.ts')
/** Goes into a command, so it must not look like anything else. */
const SESSION_ID = /^[\w-]+$/

/** What Claude Code's tools are called in pi. Anything else counts as missing. */
const PI_TOOLS: Readonly<Record<string, string[]>> = {
  Read: ['read'], Grep: ['grep'], Glob: ['find', 'ls'], LS: ['ls'], Bash: ['bash'], Edit: ['edit'], Write: ['write'], WebSearch: ['web_search'], WebFetch: ['fetch_content'],
}

const list = new Intl.ListFormat('en-GB')
const quote = (text: string) => `'${text.replaceAll("'", "'\\''")}'`
/** A folder's name can be in the name of its liaison. */
const agentArgument = (name: string) => (/^[\w:-]+$/.test(name) ? name : quote(name))
/** Whether two files compete. Upper and lower case don't tell them apart for sure. */
export const isSameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const inFolder = (path: string, command: string) => `cd ${quote(path)} && ${command}`

const isWorker = (role: string) => isSameRole(role, 'worker')

/** Which agents have this role. A liaison usually has a name of its own in every project. */
function agentsFor(role: string, { project, liaisonAgent }: Pick<SessionFacts, 'project' | 'liaisonAgent'>): string[] {
  return [...(isSameRole(role, 'liaison') ? [...(liaisonAgent ? [liaisonAgent] : []), `${project}-liaison`, 'liaison'] : [agentNameOf(role)]), includedNameOf(role)]
}

export const fileFor = (role: string, session: SessionFacts, files: AgentFile[]) =>
  agentsFor(role, session).flatMap((name) => files.find((f) => isSameName(f.name, name)) ?? [])[0]

const fresh = (path: string, command: string): Way => ({ title: 'Start a separate session, without this one’s history', steps: [{ text: 'Run this in a new terminal window. It then appears as a new agent.', command: inFolder(path, command) }] })

function noInstructions(role: string, session: SessionFacts): Obstacle {
  const [name] = agentsFor(role, session)
  return {
    reason: `The role “${role}” has no instructions yet, so the agent would not behave any differently.`,
    ways: [{ title: 'Give the role instructions', steps: [{ text: `Open Roles in the menu, choose “${role}” and click “Write instructions”. Or create the file ~/.claude/agents/${name}.md, with “name: ${name}” and what the agent should do.` }] }],
  }
}

const notLinked = (role: string, problem?: string): Obstacle => ({
  reason: `The instructions of the role “${role}” are there, but agents in Claude Code can’t use them yet.`,
  ways: [{ title: 'Run the setup', steps: [...(problem ? [{ text: `First solve this: ${problem}` }] : []), { text: 'Run this in a terminal. It only adds what is missing. This window then continues by itself.', command: inFolder(TOWER, 'npm run setup') }] }],
})

/** In Claude Code too: it skips a setting it doesn't know, and the agent then has every tool. */
const unclearLimits = (role: string, { path, unclear }: AgentFile): Obstacle => ({
  reason: `EverTower can’t tell for sure what a ${role} may do, because of how its file is written.`,
  ways: [{ title: 'Correct the file', steps: [{ text: `In ${path}, ${unclear}` }, { text: 'Write limits like this: “tools: Read, Grep”.' }] }],
})

function checkClaude(role: string, session: SessionFacts, files: AgentFile[]): Obstacle | null {
  const { startedWith, path, sessionId } = session
  if (startedWith === undefined) {
    return { reason: 'EverTower can’t tell yet how this session was started.', ways: [{ title: 'Give it a moment', steps: [{ text: 'Write a first message in its console. This window then continues by itself.' }] }] }
  }
  if (isWorker(role)) return startedWith === null ? null : { reason: `This session was started with the agent “${startedWith}”, so it isn’t a standard worker.`, ways: [fresh(path, 'claude')] }
  // Without the file, Claude Code continues such a session as a standard agent, without any limits.
  const file = fileFor(role, session, files)
  if (!file) return noInstructions(role, session)
  if (file.unclear) return unclearLimits(role, file)
  if (file.unlinked) return notLinked(role, file.setupProblem)
  if (startedWith !== null && isSameName(file.name, startedWith)) return null
  const restart: Way = {
    title: 'Restart it, and keep its history',
    steps: [{ text: 'Type /exit in its console.' }, { text: 'Run this in the same terminal window. This window then continues by itself, at the latest after your first message there.', command: inFolder(path, `claude --resume ${sessionId} --agent ${agentArgument(file.name)}`) }],
  }
  return {
    reason: startedWith === null
      ? `This session can’t become a ${role} while it is running. Claude Code sets the role when a session starts.`
      : `This session was started with the agent “${startedWith}”, not as a ${role}.`,
    ways: [...(SESSION_ID.test(sessionId) ? [restart] : []), fresh(path, `claude --agent ${agentArgument(file.name)}`)],
  }
}

function checkPi(role: string, session: SessionFacts, files: AgentFile[]): Obstacle | null {
  if (isWorker(role)) return null
  const file = fileFor(role, session, files)
  if (!file) return noInstructions(role, session)
  if (file.unclear) return unclearLimits(role, file)
  if (!session.pi?.takesRoles) {
    return {
      reason: 'The EverTower add-on in this pi session is too old to apply a role.',
      ways: [{ title: 'Update the add-on', steps: [{ text: 'Run this in a terminal.', command: `cp ${quote(ADD_ON)} ~/.pi/agent/extensions/` }, { text: 'Type /reload in the pi session. This window then continues by itself.' }] }],
    }
  }
  if (file.denied.length > 0) {
    return {
      reason: 'The role forbids some tools with “disallowedTools”. In pi, others could do the same, so EverTower can’t guarantee it.',
      ways: [{ title: 'Name the allowed tools instead', steps: [{ text: `In ${file.path}, replace “disallowedTools” with “tools” and the tools the role may use.` }] }],
    }
  }
  const missing = (file.tools ?? []).filter((t) => !Object.hasOwn(PI_TOOLS, t) || !PI_TOOLS[t]!.every((p) => session.pi!.tools.includes(p)))
  if (missing.length === 0) return null
  return {
    reason: `This pi session doesn’t have what the role needs: ${list.format(missing)}.`,
    ways: [
      { title: 'Add it to pi', steps: [{ text: 'Install a pi package with this tool, then type /reload in the session.' }] },
      { title: 'Or use Claude Code', steps: [{ text: 'It has the tools this role was written for.', command: inFolder(session.path, `claude --agent ${agentArgument(file.name)}`) }] },
    ],
  }
}

/** Its add-on could stop, and Copilot would go on without the role's limits. So there are no roles with limits there. */
function checkCopilot(role: string, session: SessionFacts, files: AgentFile[]): Obstacle | null {
  if (isWorker(role)) return null
  const file = fileFor(role, session, files)
  if (!file) return noInstructions(role, session)
  return {
    reason: `In GitHub Copilot, agents can only be workers. EverTower couldn’t guarantee what a ${role} may do there.`,
    ways: [{ title: `Use Claude Code for a ${role}`, steps: [{ text: 'Run this in a terminal. It then appears as a new agent.', command: inFolder(session.path, `claude --agent ${agentArgument(file.name)}`) }] }],
  }
}

const CHECKS = { claude: checkClaude, pi: checkPi, copilot: checkCopilot }

/** Null when the agent really has this role, or gets it as soon as the user says so. Otherwise why not, and what to do. */
export const checkRole = (role: string, session: SessionFacts, files: AgentFile[]): Obstacle | null =>
  CHECKS[session.tool](role, session, files)

/** What the add-on has to apply. Null for a standard agent. Only for roles that passed the check. */
export function piRoleFor(role: string, session: SessionFacts, files: AgentFile[]): PiRole | null {
  const file = isWorker(role) ? undefined : fileFor(role, session, files)
  if (!file) return null
  const tools = file.tools && [...new Set(file.tools.flatMap((t) => PI_TOOLS[t] ?? []))]
  const print = createHash('sha256').update(JSON.stringify([role, file.instructions, tools])).digest('hex')
  return { name: role, print, text: file.instructions, tools }
}

/** Starts a new session. In pi, EverTower gives the role afterwards. */
export const freshCommand = (tool: Tool, path: string, agent?: string, /** Another folder it may read. */ addDir?: string): string =>
  inFolder(path, tool !== 'claude' ? tool : ['claude', ...(addDir ? ['--add-dir', quote(addDir)] : []), ...(agent ? ['--agent', agentArgument(agent)] : [])].join(' '))

/** Continues a session with everything it remembers. */
export const restartCommand = (tool: Tool, sessionId: string, path: string): string | null =>
  (SESSION_ID.test(sessionId) ? inFolder(path, resumeCommand(tool, sessionId)) : null)
