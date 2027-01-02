import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { agentNameOf, includedNameOf, isSameRole, MAIL_TOOLS, TALK_TOOLS } from '../shared/roles.ts'
import { agentsNamedIn, cantBeStarted, canOnlyRead, isLead, withoutAgents } from '../shared/lead.ts'
import { resumeCommand, TOOL_NAMES } from '../shared/tools.ts'
import type { Tool } from '../shared/tools.ts'
import type { Obstacle, Way } from '../shared/types.ts'
import { placeOf } from './agentFiles.ts'
import type { AgentFile } from './agentFiles.ts'
import type { ActiveRole, Guard, PiRole } from './piLink.ts'

/** What is known about an open session, as far as it matters for a role. */
export interface SessionFacts {
  tool: Tool
  sessionId: string
  path: string
  project: string
  /** The agent it was started with. Null for none, undefined when that isn't known yet. */
  startedWith: string | null | undefined
  liaisonAgent?: string
  /** Only for an open session in Copilot. Nothing active is null, and an older add-on doesn't tell. */
  copilot?: { active: ActiveRole | null | undefined; available?: string[] | null | undefined }
  pi?: { /** False for an older add-on. */ takesRoles: boolean; tools: string[]; role: { name: string; print: string } | null; /** Missing for an older add-on. */ guard?: Guard }
}

const TOWER = resolve(import.meta.dirname, '../..')
const ADD_ON = resolve(import.meta.dirname, '../../pi/ever-tower.ts')
/** Goes into a command, so it must not look like anything else. */
const SESSION_ID = /^[\w-]+$/

/** What Claude Code's tools are called in pi. Anything else counts as missing. */
const PI_TOOLS: Readonly<Record<string, string[]>> = {
  Read: ['read'], Grep: ['grep'], Glob: ['find', 'ls'], LS: ['ls'], Bash: ['bash'], Edit: ['edit'], Write: ['write'], WebSearch: ['web_search'], WebFetch: ['fetch_content'],
  SendMessage: ['send_message'], ListAgents: [], send_message: ['send_message'], 'mcp__ever-tower__send_message': ['send_message'],
}

/** As if a session had everything that pi can have. */
export const ALL_PI_TOOLS = Object.values(PI_TOOLS).flat()
/** All a candidate gets there. */
const PI_READING_TOOLS = ['read', 'grep', 'find', 'ls']

/** Any other role works without messages to other agents, but a liaison would only be a label. */
const neededTools = ({ name, tools }: AgentFile): string[] => (tools ?? []).filter((t) => !MAIL_TOOLS.includes(t)).filter((t) => /(?:^|-)liaison$/i.test(name) || !TALK_TOOLS.includes(t))

const list = new Intl.ListFormat('en-GB')
export const quote = (text: string) => `'${text.replaceAll("'", "'\\''")}'`
/** A folder's name can be in the name of its liaison. */
const agentArgument = (name: string) => (/^[\w:-]+$/.test(name) ? name : quote(name))
/** Whether two files compete. Upper and lower case don't tell them apart for sure. */
export const isSameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
export const inFolder = (path: string, command: string) => `cd ${quote(path)} && ${command}`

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

const notLinked = (role: string, problem?: string, tool: Tool = 'claude'): Obstacle => ({
  reason: `The instructions of the role “${role}” are there, but agents in ${TOOL_NAMES[tool]} can’t use them yet.`,
  ways: [{ title: 'Run the setup', steps: [...(problem ? [{ text: `First solve this: ${problem}` }] : []), { text: 'Run this in a terminal. It only adds what is missing. This window then continues by itself.', command: inFolder(TOWER, 'npm run setup') }] }],
})

/** In Claude Code too: it skips a setting it doesn't know, and the agent then has every tool. */
const unclearLimits = (role: string, { path, unclear }: AgentFile): Obstacle => ({
  reason: `EverTower can’t tell for sure what a ${role} may do, because of how its file is written.`,
  ways: [{ title: 'Correct the file', steps: [{ text: `In ${path}, ${unclear}` }, { text: 'Write limits like this: “tools: Read, Grep”.' }] }],
})

/** Claude Code brings these along, and most of them can do everything. */
const BUILT_IN = /^(?:claude|explore|plan|general-purpose|statusline-setup|claude-code-guide|web-fetch)$|:/i
/** Whether a research lead, or anyone it can start, could do more than read. */
function leadProblem({ tools, path }: AgentFile, files: AgentFile[]): Obstacle | null {
  const correct = (reason: string, text: string): Obstacle => ({ reason, ways: [{ title: 'Correct it', steps: [{ text }] }] })
  if (tools === null || !canOnlyRead(withoutAgents(tools))) return correct('A research lead may only read, search the web and start named helpers. The file of the role allows more.', `In ${path}, leave only such tools under “tools”, and name each helper, as in “Agent(tower-researcher)”.`)
  for (const name of agentsNamedIn(tools)) {
    const file = files.find((f) => isSameName(f.name, name))
    // Nobody can start what isn't there.
    if (file ? file.unclear || !canOnlyRead(file.tools) : BUILT_IN.test(name)) return correct(cantBeStarted(name), `Allow ${name} only reading and the web, or take it out of the lead’s workflows and out of ${path}.`)
  }
  return null
}

/** Elsewhere nobody has tried whether a lead and its helpers really can't do more, whatever their files say. */
const leadElsewhere = (role: string, tool: string, path: string): Obstacle | null => isLead(role)
  ? { reason: `An agent in ${tool} can’t be a research lead. That is only possible in Claude Code.`, ways: [{ title: 'Use Claude Code for it', steps: [{ text: 'Run this in a terminal. It then appears as a new agent.', command: inFolder(path, 'claude --agent tower-research-lead') }] }] }
  : null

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
  const unsafe = isLead(role) ? leadProblem(file, files) : null
  if (unsafe) return unsafe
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

/** The version of the guard that this EverTower needs. */
export const GUARD_VERSION = 1
/** Without it, nothing keeps an agent in pi from changing other projects by mistake, so it gets nothing. */
function guardProblem({ pi }: SessionFacts): Obstacle | null {
  if (pi?.guard && pi.guard.version >= GUARD_VERSION) return null
  return {
    reason: 'The safety check has failed: the EverTower add-on in this pi session is too old to ask you before the agent changes other projects, pushes or merges.',
    ways: [{ title: 'Update the add-on', steps: [{ text: 'Run this in a terminal.', command: `cp ${quote(ADD_ON)} ~/.pi/agent/extensions/` }, { text: 'Type /reload in the pi session. This window then continues by itself.' }] }],
  }
}

function checkPi(role: string, session: SessionFacts, files: AgentFile[]): Obstacle | null {
  const unguarded = guardProblem(session)
  if (unguarded) return unguarded
  if (isWorker(role)) return null
  const elsewhere = leadElsewhere(role, 'pi', session.path)
  if (elsewhere) return elsewhere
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
  const missing = neededTools(file).filter((t) => !Object.hasOwn(PI_TOOLS, t) || !PI_TOOLS[t]!.every((p) => session.pi!.tools.includes(p)))
  if (missing.length === 0) return null
  return {
    reason: `This pi session doesn’t have what the role needs: ${list.format(missing)}.`,
    ways: [
      { title: 'Add it to pi', steps: [{ text: 'Install a pi package with this tool, then type /reload in the session.' }] },
      { title: 'Or use Claude Code', steps: [{ text: 'It has the tools this role was written for.', command: inFolder(session.path, `claude --agent ${agentArgument(file.name)}`) }] },
    ],
  }
}

/** Copilot knows these by the names Claude Code uses, and ignores all others. */
const COPILOT_TOOLS = ['Read', 'Grep', 'Glob', 'Bash', 'Edit', 'Write', 'WebSearch', 'WebFetch']
/** Why Copilot can't keep to the limits of a role, or can't do its work. */
export function problemInCopilot(file: AgentFile): string | null {
  const { tools, denied } = file
  if (denied.length > 0) return 'The role forbids some tools with “disallowedTools”, and Copilot doesn’t keep to that. Name the allowed ones with “tools” instead.'
  const missing = neededTools(file).filter((t) => !COPILOT_TOOLS.includes(t) && !(TALK_TOOLS.includes(t) && tools?.includes('send_message')))
  if (missing.length > 0) return `Copilot doesn’t have what the role needs: ${list.format(missing)}.`
  // There, one tool does both.
  if (tools && tools.includes('Edit') !== tools.includes('Write')) return 'Copilot can’t tell changing a file from creating one, so the role needs both “Edit” and “Write”, or neither.'
  return null
}
/** Whether a session can send messages is checked apart from its role, so it doesn't matter whether Copilot names the tools for them. */
const withoutTalk = (tools: string[] | null) => tools && tools.filter((t) => !TALK_TOOLS.includes(t) && !MAIL_TOOLS.includes(t))
function isSameTools(first: string[] | null, second: string[] | null): boolean {
  const [a, b] = [withoutTalk(first), withoutTalk(second)]
  return a && b ? a.length === b.length && a.every((t) => b.includes(t)) : a === b
}

/** Copilot itself says which role is active, from which file and with which tools. Only that counts. */
function checkCopilot(role: string, session: SessionFacts, files: AgentFile[]): Obstacle | null {
  const { path, sessionId, copilot } = session
  const elsewhere = leadElsewhere(role, 'GitHub Copilot', path)
  if (elsewhere) return elsewhere
  const active = copilot?.active
  const inSession = (name: string): Way => ({ title: 'Change it in the session', steps: [{ text: `Type /agent in its console and choose “${name}”. This window then continues by itself.` }] })
  if (isWorker(role)) {
    return active ? { reason: `The role “${active.name}” is active in this session, so it isn’t a standard worker.`, ways: [inSession('Default'), fresh(path, 'copilot')] } : null
  }
  const file = fileFor(role, session, files)
  if (!file) return noInstructions(role, session)
  if (file.unclear) return unclearLimits(role, file)
  const problem = problemInCopilot(file)
  if (problem) return { reason: `An agent in GitHub Copilot can’t be a ${role}. ${problem}`, ways: [{ title: 'Use Claude Code for it', steps: [{ text: 'Run this in a terminal. It then appears as a new agent.', command: inFolder(path, `claude --agent ${agentArgument(file.name)}`) }] }] }
  if (file.notInCopilot === 'setup') return notLinked(role, file.copilotSetupProblem, 'copilot')
  if (file.notInCopilot) return { reason: `Copilot doesn’t find the instructions of the role “${role}”: they are in a folder that only Claude Code reads.`, ways: [{ title: 'Move them', steps: [{ text: `Move ${file.path} into the folder for your own roles. Roles in the menu says at the bottom where that is.` }, { text: 'Run this in a terminal.', command: inFolder(TOWER, 'npm run setup') }] }] }
  if (copilot && active === undefined) {
    return { reason: 'The EverTower add-on in this Copilot session is too old to tell which role is active.', ways: [{ title: 'Update the add-on', steps: [{ text: 'Run this in a terminal.', command: inFolder(TOWER, 'npm run setup') }, { text: 'Type /exit in the console of the session, then open it again.', ...(SESSION_ID.test(sessionId) && { command: inFolder(path, resumeCommand('copilot', sessionId)) }) }] }] }
  }
  const isThisFile = active?.path != null && placeOf(active.path) === placeOf(file.path)
  if (active && isThisFile && isSameTools(active.tools, file.tools)) return null
  if (active && !isThisFile && isSameName(active.name, file.name)) {
    return { reason: `Copilot uses another file for “${file.name}”: ${active.path ?? 'it doesn’t say which'}.`, ways: [{ title: 'Rename one of them', steps: [{ text: `Give it another file name and another “name:”. EverTower expects ${file.path}` }, { text: `Then type /agent in the console and choose “${file.name}”.` }] }] }
  }
  return {
    reason: active && isThisFile ? `The tools in the file of the role “${role}” have changed since this session got it.`
      : active ? `The role “${active.name}” is active in this session, not ${role}.` : `This session doesn’t have the role “${role}”.`,
    ways: [
      ...(copilot ? [inSession(file.name)] : []),
      ...(SESSION_ID.test(sessionId) ? [{ title: 'Restart it, and keep its history', steps: [...(copilot ? [{ text: 'Type /exit in its console.' }] : []), { text: 'Run this in a terminal. This window then continues by itself.', command: inFolder(path, `${resumeCommand('copilot', sessionId)} --agent ${agentArgument(file.name)}`) }] }] : []),
      fresh(path, `copilot --agent ${agentArgument(file.name)}`),
    ],
  }
}

/** What Copilot calls its tools for reading. The model decides which one it gets for searching. */
const COPILOT_READING_TOOLS = ['view', 'grep', 'rg', 'glob']
/** Whether a session can't do more than read, whatever its role allows. Only what Copilot says about it counts. While it opens, its list is still empty, which proves nothing. */
export const onlyReads = (available: string[] | null | undefined): boolean => available != null && available.length > 0 && available.every((t) => COPILOT_READING_TOOLS.includes(t))

const copilotCommand = (path: string, { sessionId, agent, dirs, isLimited }: { sessionId?: string | undefined; agent: string | undefined; dirs: string[]; isLimited: boolean }): string =>
  inFolder(path, ['copilot', ...(sessionId ? ['--resume', sessionId] : []), ...(agent ? ['--agent', agentArgument(agent)] : []), ...(isLimited ? ['--available-tools=view,grep,glob'] : []), ...dirs.flatMap((d) => ['--add-dir', quote(d)])].join(' '))

/** Opens a Copilot session for someone the user wants to meet, or theirs again. Its tools are fixed from then on. */
export const copilotCandidateCommand = (path: string, agent: string | undefined, dirs: string[], sessionId?: string): string | null =>
  (sessionId !== undefined && !SESSION_ID.test(sessionId) ? null : copilotCommand(path, { sessionId, agent, dirs, isLimited: true }))

/** What is wrong with the role itself, or with what the session tells. */
function copilotBasics(role: string, session: SessionFacts, files: AgentFile[]): Obstacle | null {
  const file = isWorker(role) ? undefined : fileFor(role, session, files)
  const itself = checkCopilot(role, { ...session, copilot: { active: file ? { name: file.name, path: file.path, tools: file.tools } : null } }, files)
  if (itself || !session.copilot) return itself
  const { active, available } = session.copilot
  if (active === undefined || available === undefined) return { reason: 'The EverTower add-on in this Copilot session is too old to tell what it may do.', ways: [{ title: 'Update the add-on', steps: [{ text: 'Run this in a terminal.', command: inFolder(TOWER, 'npm run setup') }, { text: 'Type /exit in the console of the session, then open it again.' }] }] }
  return available === null || available.length === 0 ? { reason: 'Copilot doesn’t tell yet what this session may do.', ways: [{ title: 'Give it a moment', steps: [{ text: 'This window continues by itself.' }] }] } : null
}

/** Until they are employed: the right role, and nothing but reading. Without an open session, only what is wrong with the role itself counts. */
export function checkCopilotCandidate(role: string, session: SessionFacts, files: AgentFile[], dirs: string[], /** They are a candidate already. */ isMet = false): Obstacle | null {
  const basics = copilotBasics(role, session, files)
  if (basics || !session.copilot) return basics
  const { path, sessionId, copilot: { active, available } } = session
  const isRole = checkCopilot(role, session, files) === null
  if (isRole && onlyReads(available)) return null
  const agent = isWorker(role) ? undefined : fileFor(role, session, files)?.name
  const command = copilotCandidateCommand(path, agent, dirs, sessionId)
  return {
    reason: isRole ? 'This Copilot session can do more than read. A candidate can’t, until you employ them.'
      : active ? `The role “${active.name}” is active in this Copilot session, not ${role}.` : `This Copilot session doesn’t have the role “${role}”.`,
    ways: [
      ...(isRole && isMet ? [{ title: 'Employ them', steps: [{ text: 'Click “Employ…” in your conversation.' }] }] : []),
      ...(command ? [{ title: isMet ? 'Or keep talking first' : 'Open it again', steps: [{ text: 'Type /exit in its console.' }, { text: 'Run this in a terminal. It keeps the history, and can only read.', command }] }] : []),
    ],
  }
}

/** What is still in the way of working with the whole role. Copilot gives a session its tools when it opens. */
export function checkCopilotEmployed(role: string, session: SessionFacts, files: AgentFile[], dirs: string[]): Obstacle | null {
  const basics = copilotBasics(role, session, files)
  if (basics) return basics
  const file = isWorker(role) ? undefined : fileFor(role, session, files)
  const needsMore = !file?.tools || file.tools.includes('send_message') || neededTools(file).some((t) => !['Read', 'Grep', 'Glob'].includes(t))
  const { path, sessionId, copilot } = session
  if (copilot && checkCopilot(role, session, files) === null && !(needsMore && onlyReads(copilot.available))) return null
  return {
    reason: copilot ? 'Copilot gives a session its tools when it opens, so this one has to be opened again with the whole role.' : 'The Copilot session is closed. Open it again, with the whole role.',
    ways: SESSION_ID.test(sessionId) ? [{ title: 'Open it with the whole role', steps: [...(copilot ? [{ text: 'Type /exit in its console.' }] : []), { text: 'Run this in the same terminal. It keeps the history. This window then continues by itself.', command: copilotCommand(path, { sessionId, agent: file?.name, dirs, isLimited: false }) }] }] : [],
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

/** What someone has in pi until they are employed: their role, but only for reading. */
export function piCandidateRole(name: string, role: PiRole | null): PiRole {
  const tools = PI_READING_TOOLS.filter((t) => !role?.tools || role.tools.includes(t))
  const text = [role?.text, 'You are a candidate for this role, and not employed yet. Until then you can only read files.'].filter(Boolean).join('\n\n')
  return { name, text, tools, print: createHash('sha256').update(JSON.stringify(['candidate', name, text, tools])).digest('hex') }
}

/** Starts a new session. In pi, EverTower gives the role afterwards. */
export const freshCommand = (tool: Tool, path: string, agent?: string, /** Another folder it may read. */ addDir?: string): string =>
  inFolder(path, tool === 'pi' ? tool : tool === 'copilot' ? [tool, ...(agent ? ['--agent', agentArgument(agent)] : [])].join(' ') : ['claude', ...(addDir ? ['--add-dir', quote(addDir)] : []), ...(agent ? ['--agent', agentArgument(agent)] : [])].join(' '))

/** Continues a session with everything it remembers. */
export const restartCommand = (tool: Tool, sessionId: string, path: string, /** Forgotten when a session is resumed, in Claude Code and in Copilot. */ addDirs: string[] = []): string | null =>
  (SESSION_ID.test(sessionId) ? inFolder(path, `${resumeCommand(tool, sessionId)}${tool === 'claude' && addDirs.length > 0 ? ` --add-dir ${addDirs.map(quote).join(' ')}` : tool === 'copilot' ? addDirs.map((d) => ` --add-dir ${quote(d)}`).join('') : ''}`) : null)
