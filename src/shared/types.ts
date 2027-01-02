import type { HoldUp } from './holdUps.ts'
import type { MailState } from './letter.ts'
import type { RoleAccess } from './roles.ts'
import type { ChangedLine } from './diff.ts'
import type { OtherTool, Tool } from './tools.ts'
import type { ImportState } from './imports.ts'
import type { GroupState } from './groups.ts'
import type { Progress } from './steps.ts'
import type { Task } from './tasks.ts'
import type { Step, Workflow } from './workflows.ts'
/** "waiting" needs the user in its console. "standby" has stopped until someone writes to it, as a liaison does between messages. */
export type Status = 'working' | 'waiting' | 'standby' | 'idle' | 'offline'

export interface Person {
  id: string
  repo: string
  /** Name of a role. "liaison" also writes the notes in the project's inbox, and "worker" looks different. */
  role: string
  name: string
  photo: string
  /** How they talk when it isn't about work. */
  character?: string
  /** Where they work now, and where new sessions of theirs are expected. Missing for Claude Code. An older session may be in another tool. */
  tool?: OtherTool
  /** The agent their sessions start with. Null for a standard session. */
  agent?: string | null
  /** Added on the page, so it can be removed there. */
  added?: true
  /** Someone else does their work now, because their history was lost or the user replaced them. Only their earlier messages are left. */
  former?: { /** Person id */ by: string; name: string; at: string; /** By the user's decision. */ replaced?: true }
  /** Reincarnated: a new person who does the work of someone whose history was lost. */
  tookOver?: { /** Person id */ from: string; name: string; at: string }
  /** Whose work the user has given them, next to their own. */
  replaces?: { /** Person id */ from: string; name: string; at: string }[]
  /** What the user wants from them, apart from what their role says. Both texts may be empty. */
  assignment?: Assignment & { /** Last change */ at: string }
  /** Not employed yet: the user is still getting to know them. */
  candidate?: true
  /** Only for a coordinator: the projects they talk about. */
  covers?: string[]
  /** Only for a candidate: whose work they take over when they are employed. */
  succeeds?: string
}

/** A role as someone new in a project would get it. */
export interface NewRole { name: string; description: string; obstacle: Obstacle | null; /** What they may use once employed: null for every tool. */ tools: string[] | null; /** Only in pi, where the user approves the instructions. */ file?: RoleFile; /** Only in Copilot: opens a session for someone with this role, which can only read. */ command?: string }

/** Where someone new can be met, and how to open pi there. */
export interface MeetingPlace { project: string; path: string; command: string }

export interface Assignment { /** A few words that tell people with the same role apart. */ topic: string; text: string }

export interface Role {
  id: string
  name: string
  description: string
  /** Where its instructions are. Null when there are none, so nobody can get it. Missing for a worker, who needs none. */
  file?: string | null
  /** Claude Code doesn't find it before the user has run the setup. */
  needsSetup?: true
  /** Why the setup couldn't change that now. */
  setupProblem?: string
  /** Whether agents in GitHub Copilot can have it, and what to know about that. */
  copilot?: { state: 'ready' | 'setup' | 'no'; note?: string }
  /** Whose file it is, when it is neither in a project nor in Claude Code's folder. */
  source?: 'included' | 'own'
}
/** What the user writes for a role of their own. */
export interface RoleText { instructions: string; access: RoleAccess }

/** With instructions when the user has written some. */
export type RoleInput = Pick<Role, 'name' | 'description'> & Partial<RoleText>

/** Why something can't be done, and what the user can do instead. */
export interface Obstacle { reason: string; ways: Way[] }
/** The file of a role says something else than what the user approved. */
export interface RoleUpdate {
  print: string
  /** Nothing was approved before. */
  isFirst: boolean
  path: string
  pathBefore: string | null
  /** Null for every tool. */
  tools: string[] | null
  toolsBefore: string[] | null
  lines: ChangedLine[]
  /** Why the new version wouldn't work. */
  obstacle: Obstacle | null
}
export interface Way { title: string; steps: { text: string; command?: string }[] }

export interface RoleFile { path: string; tools: string[] | null; instructions: string; /** Which version this is. */ print: string }

export interface Returning {
  id: string
  name: string
  role: string
  obstacle: Obstacle | null
  /** Set when they worked in another tool until now. */
  movesFrom?: Tool
  /** Only in pi, when the user has to approve the instructions first. */
  file?: RoleFile
}

/** Someone whose history is gone. A new person can take over their work in an open session. */
export interface Lost {
  id: string
  name: string
  role: string
  /** Null when the photo doesn't tell. */
  isMan: boolean | null
  obstacle: Obstacle | null
  /** Only in pi, where the user has to approve the instructions first. */
  file?: RoleFile
}

/** Everything needed to decide who an open session is. */
export interface SessionChoices {
  agent: RunningAgent
  /** Set when the session can't be added, because it is someone's already. */
  owner: string | null
  roles: { name: string; description: string; obstacle: Obstacle | null; /** Where its instructions are, and what it may use: null for every tool. */ file?: RoleFile }[]
  /** People whose session is closed and who can go on in this one. In Claude Code they get the role it was started with. */
  returning: Returning[]
  /** People who can't come back, and need a successor. */
  successors: Lost[]
  /** Someone who was removed and had this session, or one like it. With the same photo they come back. */
  before?: Pick<Person, 'name' | 'photo'> & { /** It is their own session, not only one like it. */ isTheirs: boolean; assignment?: Assignment }
}

/** An open session of nobody in EverTower. Nothing of its messages is known. */
export interface RunningAgent {
  sessionId: string
  name: string
  /** Name of its folder. */
  project: string
  path: string
  /** Only in Copilot: it really can't do more than read, so a candidate can be met there. */
  onlyReads?: true
  status: Status
  tool?: OtherTool
}

export type Party =
  | { type: 'person'; personId: string }
  | { type: 'you' }
  | { type: 'outside'; name: string }

/** How a message from the user is doing. "read" means it is in the receiver's transcript. */
export interface Outgoing {
  /** "waiting" until someone can be reached who couldn't be when it was written. */
  state: 'waiting' | 'sending' | 'sent' | 'read' | 'failed' | 'unknown'
  /** Why it failed, or what the user should know about it. */
  reason: string | null
  urgent: boolean
  /** The item it answers. */
  answers: string | null
  /** For a message to everyone: who has to reply. */
  audience?: 'all' | 'affected'
  /** Only when everyone has to reply. */
  replied?: boolean
  /** The newest version of a message that was edited. */
  edited?: true
  /** It can still be edited: nothing was sent to this agent after it. */
  canEdit?: true
  /** Written on the user's phone. */
  viaSignal?: true
  /** Name of the session that got it, for the last message to someone. */
  session?: string
  /** The user is writing a new version. Whether its agent knows: the note to wait is on its way, sent, read, or couldn't be sent. "unneeded" when the message never arrived. */
  editing?: 'sending' | 'sent' | 'read' | 'untold' | 'unneeded'
}

export interface Reaction { personId: string; emoji: string }
export interface Item {
  id: string
  /** "closing" is the last text of an agent's turn, written in its console. */
  kind: 'cross' | 'within' | 'update' | 'closing'
  via: 'message' | 'note' | 'recap' | 'reply' | 'closing'
  /** Only for closing replies: the session that wrote it. */
  sessionId?: string
  /** The tool of that session. Missing for Claude Code. */
  tool?: OtherTool
  /** ISO time */
  at: string
  /** True for inbox bullets that existed on the first run: only their date is known. */
  dateOnly: boolean
  from: Party
  /** Null for updates. */
  to: Party | null
  text: string
  summary: string | null
  /** Null unless `via` is 'message'. */
  delivery: 'confirmed' | 'unconfirmed' | 'failed' | null
  edited: boolean
  /** True for notes that are only for information. */
  isInfo?: boolean
  /** For notes, answers and questions to the user: still waiting, finished, or replaced by a newer version. Null for everything else. */
  forYou: 'open' | 'done' | 'replaced' | null
  /** Colleagues whom a closing reply addresses, and who got nothing of it from EverTower. */
  missed?: string[]
  /** Those to whom the user had it passed on. */
  passed?: { personId: string; isRead: boolean }[]
  /** The file in which EverTower has saved it for the team. */
  saved?: string
  /** The user has put it aside without an answer. */
  aside?: true
  /** The conversation it was written in, for the user's messages there and the replies to them. */
  chat?: string
  /** Only for closing replies to what the user typed in that session itself: when that was. */
  typedAt?: string
  /** Null unless the user wrote it in EverTower. */
  outgoing: Outgoing | null
  /** Only on the page: a message to everyone stands for the copies its receivers got. */
  copies?: Item[]
  /** Set for an answer of only emoji: the user's message it belongs to. */
  reactsTo?: string
  /** Only on the page: what agents answered with only emoji. */
  reactions?: Reaction[]
}

export interface Conversation {
  id: string
  name: string
  members: string[] | 'all'
  updates: 'none' | 'with' | 'only'
  /** Out of the way, until the user opens it again. Only for conversations the user created. */
  closed?: true
}

/** An open session, and how the user gets to it. */
export interface Console {
  name: string
  status: Status
  /** For `claude attach`. Null for sessions in their own terminal window. */
  attachId: string | null
  sessionId?: string
  /** Missing for Claude Code. */
  tool?: OtherTool
}

/** An earlier session in another tool: how to open it, or why that would bring someone back without their role. */
export type Elsewhere = { tool: Tool; restart: string } | { tool: Tool; problem: string }

/** The session that continues when the user writes to someone who is offline. */
export interface Asleep { sessionId: string; name: string; lastUsed: string }

export interface PersonState {
  personId: string
  status: Status
  sessions: string[]
  /** The same sessions in the same order, with more details. */
  consoles?: Console[]
  /** Only when no session is open. */
  asleep?: Asleep
  /** Added by the page: the session that the user wants their messages to go to. */
  chosen?: { name: string; isOpen: boolean }
  /** What the file of their role says about messages to others: it doesn't allow them, or only names the tools that Claude Code itself has. */
  mail?: 'none' | 'old'
  /** Set when the role isn't real in an open session. Nothing is sent to them then. */
  roleProblem?: Obstacle
  /** Only for an open session in pi that has passed the safety check. `safeGuard` says whether the user's own add-on was there too. */
  guarded?: { safeGuard: boolean }
  /** Only in pi, where EverTower applies the role: a version the user hasn't approved. The old one stays until then. */
  roleUpdate?: RoleUpdate
  /** Set when they can't come back, because the history of their last session is gone. Says how to get a successor. */
  lost?: Obstacle
  /** Set when someone new could be met on the page and take over. */
  canMeetSuccessor?: true
  /** Only for a candidate in Copilot: what the user has to do in the terminal before they can be employed. */
  toEmploy?: Obstacle
  /** The command that continues their last session. */
  restart?: string
  /** The same for their last session in each tool they don't work in now. */
  elsewhere?: Elsewhere[]
}

/** "changed" when the phone has a new safety number, so nobody knows whose it is until it is connected again. */
/** When messages go to the user's phone: always, never, or after so many minutes without using the page. */
export interface PhoneTiming { when: 'auto' | 'always' | 'never'; minutes: number; /** Whether they go there now. */ isOpen: boolean }

export interface SignalState {
  status: 'off' | 'starting' | 'pairing' | 'on' | 'down' | 'changed'
  /** The number that Signal CLI has, to which the user writes. */
  account?: string
  /** Set when Signal CLI has several, and the user has to choose. */
  accounts?: string[]
  /** To be sent from the phone, until this time. */
  code?: string
  until?: string
  problem?: string
  /** What has to be set up before a phone can be connected: Signal CLI itself, or a number for it. */
  missing?: 'program' | 'number'
  /** Messages that didn't reach the phone. */
  undelivered: number
  timing?: PhoneTiming
}

/** Where EverTower looks for the agents of a tool, and what it finds. */
export interface Place {
  tool: Tool
  dir: string
  /** "missing" is the folder, "noProgram" Claude Code itself. */
  state: 'ready' | 'missing' | 'noProgram' | 'noAnswer' | 'noAddOn' | 'oldAddOn'
  /** It is running, but no session answers. */
  unreached?: true
}

/** What is in a folder, for choosing one. */
export interface FolderList {
  dir: string
  /** Why this folder can't be used for the tool. */
  problem: string | null
  folders: { name: string; /** The tool keeps its files there. */ fits: boolean }[]
}

/** A step as it is now. */
export interface StepState extends Step {
  /** Why the project's worker couldn't start this helper. */
  obstacle: Obstacle | null
  /** When it last ran, as seen in the sessions of the project. */
  last: string | null
  isDue: boolean
  /** What the worker calls it. */
  agent?: string
  /** Where its instructions are, and what it may use: null for every tool. */
  file?: string
  tools?: string[] | null
}
/** Whether a role can be a helper of a project's worker. */
export interface HelperRole { name: string; obstacle: Obstacle | null; /** Its instructions as they are now, and what stands for them. */ print: string | null; text: string | null }
export interface WorkflowState extends Omit<Workflow, 'steps'> { steps: StepState[] }

export interface QueueState { tasks: Task[]; /** Why the next task of a project has to wait. */ holdUps: Record<string, HoldUp>; /** How far the workers are, by the ID of the task. Only for tasks whose worker has written down its steps. */ progress?: Record<string, Progress> }

/** A confirmed change of the team that isn't finished. */
export interface ReplacementState {
  id: string; leaving: string[]; successor: string; at: string
  /** "handover": nothing has changed yet. "news": the change is made, and some still have to hear of it. */
  stage: 'handover' | 'news'
  /** Whose handover is missing, or who hasn't been told. */
  waiting: string[]
}

export interface TowerState {
  /** Missing in tests that don't need them. */
  replacements?: ReplacementState[]
  /** Messages between agents. Missing in tests that don't need it. */
  mail?: MailState
  /** Missing in tests that don't need it. */
  queue?: QueueState
  /** Missing in tests that don't need them. */
  imports?: ImportState
  /** Connected projects. Missing in tests that don't need them. */
  groups?: GroupState[]
  /** Missing in tests that don't need them. */
  workflows?: WorkflowState[]
  /** Missing in tests that don't need it. */
  places?: Place[]
  /** Missing when EverTower runs without Signal. */
  signal?: SignalState
  /** Also those who are former, for the sake of their messages. */
  people: Person[]
  /** Gives this installation its own names and order of photos. Missing in most tests. */
  seed?: string
  /** Photos that someone has or had. Nobody else gets them. */
  usedPhotos: string[]
  states: PersonState[]
  /** Address of the user's own picture. */
  yourPhoto: string | null
  running: RunningAgent[]
  roles: Role[]
  /** Where the user's own roles are saved. Missing when that isn't set. */
  rolesDir?: string
  /** Names of all projects someone can be started in. */
  projects: string[]
  conversations: Conversation[]
  items: Item[]
  warnings: string[]
}

export type TowerEvent =
  | { type: 'items'; items: Item[]; removed: string[] }
  | { type: 'queue'; queue: QueueState }
  | { type: 'replacements'; replacements: ReplacementState[] }
  | { type: 'imports'; imports: ImportState }
  | { type: 'states'; states: PersonState[] }
  | { type: 'running'; running: RunningAgent[] }
  | { type: 'warnings'; warnings: string[] }
  | { type: 'places'; places: Place[] }
  | { type: 'mail'; mail: MailState }
  | { type: 'signal'; signal: SignalState }
  | { type: 'conversations'; conversations: Conversation[] }
