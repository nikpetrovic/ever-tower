/**
 * EverTower add-on for pi.
 *
 * Lets EverTower on this machine see the status of an open pi session and pass
 * on messages that the user wrote in EverTower. It also applies the role that
 * the user gave this session there: its instructions, and only its tools.
 * In a project with a workflow, the agent can start the helpers the user chose:
 * each runs as a pi process of its own, with its own instructions and tools.
 * The agent can write to its colleagues in EverTower with the tool send_message.
 * EverTower fetches the message and decides. While the agent works on a message
 * from a colleague, it can only read and answer, until the user writes again.
 * It listens on a socket file in a folder only the user can open. Nothing goes
 * over the network.
 *
 * One JSON line in, one JSON line out:
 *   {"type":"status"}
 *   {"type":"message","sessionId":"…","id":"…","text":"…","urgent":false}
 *   {"type":"verdict","sessionId":"…","id":"…","ok":true,"text":"…"}
 *   {"type":"role","sessionId":"…","role":{"name":"…","print":"…","text":"…","tools":["read"]}}
 *   {"type":"helpers","sessionId":"…","helpers":[{"name":"…","print":"…","text":"…","tools":["read"]}]}
 */
import { execFileSync, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, realpathSync, rmSync } from 'node:fs'
import { createServer, type Server, type Socket } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path'

/** The few parts of pi that are used here, so that the file needs nothing installed. */
interface Context {
  cwd: string
  hasUI: boolean
  isIdle: () => boolean
  model?: { provider: string; id: string }
  ui: { notify: (text: string, kind: 'warning') => void; select: (title: string, options: string[]) => Promise<string | undefined> }
  sessionManager: { getSessionId: () => string; getSessionName: () => string | undefined; getEntries: () => { type: string; customType?: string; data?: unknown }[] }
}
interface ToolCall { toolName: string; input?: Record<string, unknown> }
type Blocked = { block: true; reason: string } | undefined
interface TurnEvent { systemPromptOptions: { sections?: Record<string, string> } }
interface Pi {
  on: {
    (event: 'session_start' | 'session_shutdown', handler: (event: unknown, ctx: Context) => void): void
    (event: 'before_agent_start', handler: (event: TurnEvent) => void): void
    (event: 'message_start', handler: (event: { message?: { role?: string; content?: string | { type?: string; text?: string }[] } }) => void): void
    (event: 'tool_call', handler: (event: ToolCall, ctx: Context) => Blocked | Promise<Blocked>): void
  }
  appendEntry: (customType: string, data: object) => void
  registerTool: (tool: {
    name: string; label: string; description: string; parameters: object
    execute: (id: string, params: Record<string, string>, signal: AbortSignal | undefined, onUpdate: unknown, ctx: Context) => Promise<{ content: { type: 'text'; text: string }[]; details: object }>
  }) => void
  getAllTools: () => { name: string }[]
  getActiveTools: () => string[]
  setActiveTools: (names: string[]) => void
  sendUserMessage: (text: string, options: { deliverAs: 'steer' | 'followUp' }) => void
}

/** `print` tells EverTower which version of the role this is. Without `tools` everything is allowed. */
interface Role { name: string; print: string; text: string; tools: string[] | null }

const ROLE_ENTRY = 'ever-tower-role'
const LONGEST_REQUEST = 200_000
const TIME_LIMIT_MS = 5000
const HELPER_TOOL = 'run_helper'
const LONGEST_REPORT = 40_000
const MAIL_TOOL = 'send_message'
const LONGEST_LETTER = 20_000
const MOST_WAITING = 3
const PATIENCE_MS = Number(process.env.EVER_TOWER_PATIENCE_MS) || 15_000
/** EverTower begins every message from another agent with this. */
const LETTER_START = 'MESSAGE FROM A COLLEAGUE'
/** In a message that brings along what agents said while this one was away. */
const LIMITED = 'Because this has words of other agents, you can only read and answer until I write to you again.'
/** All an agent can do with one. Nobody is asked before pi does something, so this has to be certain. */
const ALLOWED_FOR_LETTERS = ['read', 'grep', 'find', 'ls', MAIL_TOOL]

interface Verdict { ok: boolean; text: string }
interface Waiting { id: string; to: string; text: string; isSeen: boolean; finish: (verdict: Verdict) => void }

const isRole = (r: Partial<Role> | null | undefined): r is Role =>
  typeof r?.name === 'string' && typeof r.print === 'string' && typeof r.text === 'string' && (r.tools === null || (Array.isArray(r.tools) && r.tools.every((t) => typeof t === 'string')))

/** The way pi was started here. Packed into one program, it has no script. */
function ownProgram(): string[] {
  const script = process.argv[1]
  if (script && !script.startsWith('/$bunfs/') && existsSync(script)) return [process.execPath, script]
  return /^(node|bun)(\.exe)?$/i.test(basename(process.execPath)) ? ['pi'] : [process.execPath]
}

/** The last answer in what a helper has printed. */
function reportIn(output: string): { text: string; failed: string | null } {
  const ends = output.split('\n').flatMap((line) => {
    try {
      const event = JSON.parse(line)
      return event?.type === 'message_end' && event.message?.role === 'assistant' ? [event.message] : []
    } catch {
      return []
    }
  })
  const last = ends.at(-1)
  const text = (Array.isArray(last?.content) ? last.content : []).flatMap((c: { type?: string; text?: string }) => (c.type === 'text' && c.text ? [c.text] : [])).join('\n').trim()
  return { text, failed: last?.stopReason === 'stop' && text ? null : last?.errorMessage ?? 'It ended without a report.' }
}

/* ---- The guard: asks the user before an agent changes other projects, pushes or merges. It prevents mistakes: a script can still do what nobody sees here. ---- */

const GUARD_VERSION = 1
/** `projects` are the folders of all projects in EverTower. The agent may change those in `own`, and the one its session is in. */
interface Rules { projects: string[]; own: string[] }
/** Something a command does. The path is null when it can't be told. */
export interface Deed { kind: 'change' | 'push' | 'merge'; path: string | null }

/** Stands for a part of a word that is only known when the command runs. */
const UNKNOWN = '\0'
type Token = { type: 'word'; text: string } | { type: 'end' | 'open' | 'close' | 'out' | 'in' }

/** The end of a `$(…)` that begins before `from`. */
function closing(text: string, from: number): number {
  let depth = 1
  for (let i = from; i < text.length; i++) {
    if (text[i] === '\\') i++
    else if (text[i] === "'") i = Math.max(i, text.indexOf("'", i + 1))
    else if (text[i] === '(') depth++
    else if (text[i] === ')' && --depth === 0) return i
  }
  return text.length
}

/** Splits a command like a shell does. Commands inside others, as in `$(…)`, are in `inner`. */
function tokensOf(command: string): { tokens: Token[]; inner: string[] } {
  const tokens: Token[] = []
  const inner: string[] = []
  const known = new Map<string, string>()
  const heredocs: string[] = []
  let word: string | null = null
  let isStart = true
  let i = 0
  const add = (text: string) => { word = (word ?? '') + text }
  const endWord = () => {
    if (word === null) return
    const text = word
    word = null
    const [, name, value] = /^([A-Za-z_]\w*)=([\s\S]*)$/.exec(text) ?? []
    if (isStart && name) known.set(name, value!)
    else if (text !== 'export') isStart = false
    tokens.push({ type: 'word', text })
  }
  const mark = (type: 'end' | 'open' | 'close' | 'out' | 'in') => {
    endWord()
    tokens.push({ type })
    if (type !== 'out' && type !== 'in') isStart = true
  }
  const expand = () => {
    if (command[i + 1] === '(') {
      const end = closing(command, i + 2)
      inner.push(command.slice(i + 2, end))
      i = end + 1
      return add(UNKNOWN)
    }
    const [all, braced, plain] = /^\$(?:\{([^}]*)\}|(\w+|[@*#?$!-]))/.exec(command.slice(i)) ?? []
    if (!all) { i++; return add('$') }
    i += all.length
    const name = braced ?? plain!
    add(known.get(name) ?? process.env[name] ?? UNKNOWN)
  }
  const backticks = () => {
    const end = command.indexOf('`', i + 1)
    inner.push(command.slice(i + 1, end < 0 ? undefined : end))
    i = end < 0 ? command.length : end + 1
    add(UNKNOWN)
  }
  const quoted = () => {
    add('')
    for (i++; i < command.length && command[i] !== '"';) {
      if (command[i] === '\\') { add(command[i + 1] ?? ''); i += 2 }
      else if (command[i] === '$') expand()
      else if (command[i] === '`') backticks()
      else add(command[i++]!)
    }
    i++
  }
  /** What follows is text for a program, not commands. */
  const skipHeredocs = () => {
    for (const mark of heredocs.splice(0)) {
      while (i < command.length) {
        const end = command.indexOf('\n', i)
        const line = command.slice(i, end < 0 ? undefined : end)
        i = end < 0 ? command.length : end + 1
        if (line.trim() === mark) break
      }
    }
  }
  while (i < command.length) {
    const c = command[i]!
    const rest = command.slice(i, i + 200)
    const heredoc = /^<<-?[ \t]*(['"]?)([\w.-]+)\1/.exec(rest)
    if (c === '\\') { if (command[i + 1] !== '\n') add(command[i + 1] ?? ''); i += 2 }
    else if (c === "'") { const end = command.indexOf("'", i + 1); add(command.slice(i + 1, end < 0 ? undefined : end)); i = end < 0 ? command.length : end + 1 }
    else if (c === '"') quoted()
    else if (c === '$') expand()
    else if (c === '`') backticks()
    else if (c === '#' && word === null) { const end = command.indexOf('\n', i); i = end < 0 ? command.length : end }
    else if (c === '\n') { mark('end'); i++; skipHeredocs() }
    else if (/\s/.test(c)) { endWord(); i++ }
    else if (rest.startsWith('<<<')) { mark('in'); i += 3 }
    else if (heredoc) { endWord(); heredocs.push(heredoc[2]!); i += heredoc[0].length }
    else if (/^[<>]\(/.test(rest)) { const end = closing(command, i + 2); inner.push(command.slice(i + 2, end)); add(UNKNOWN); i = end + 1 }
    else if (c === '<') { mark('in'); i++ }
    else if (c === '>' || rest.startsWith('&>')) {
      // The number before it says which output is meant.
      if (word !== null && /^\d+$/.test(word)) word = null
      const [arrow] = /^(?:&>>?|>>|>\||>)/.exec(rest)!
      i += arrow.length
      const [copy] = /^&(\d+|-)/.exec(command.slice(i, i + 20)) ?? []
      if (copy) { endWord(); i += copy.length } else { if (command[i] === '&') i++; mark('out') }
    }
    else if (c === '(') { mark('open'); i++ }
    else if (c === ')') { mark('close'); i++ }
    else if (c === ';' || c === '&' || c === '|') { mark('end'); i++ }
    else { add(c); i++ }
  }
  endWord()
  return { tokens, inner }
}

const BEFORE_A_COMMAND = ['if', 'then', 'else', 'elif', 'do', 'while', 'until', '!', '{', 'time', 'sudo', 'command', 'nohup', 'exec', 'env', 'xargs', 'export']
const CHANGES_ALL = ['touch', 'mkdir', 'rmdir', 'tee', 'truncate', 'mv', 'chmod', 'chown']
const CHANGES_LAST = ['cp', 'ln', 'install', 'rsync']
const ONLY_READS = ['status', 'log', 'diff', 'show', 'fetch', 'ls-files', 'ls-remote', 'ls-tree', 'rev-parse', 'rev-list', 'blame', 'grep', 'cat-file', 'describe', 'shortlog', 'merge-base', 'for-each-ref', 'reflog', 'push', 'help', 'version']
const LISTS_OR_CHANGES = ['branch', 'tag', 'remote', 'worktree', 'config', 'stash']
const isFlag = (text: string) => text.startsWith('-') && text !== '-'

/** What a command does outside of reading, as far as it can be seen. Relative paths begin at `cwd`. */
export function deedsIn(command: string, cwd: string | null, depth = 0): Deed[] {
  if (depth > 4) return []
  const { tokens, inner } = tokensOf(command)
  const deeds: Deed[] = []
  const folders: (string | null)[] = []
  let here = cwd
  const placeOf = (text: string): string | null => {
    const at = text.indexOf(UNKNOWN)
    const sure = at < 0 ? text : text.slice(0, text.lastIndexOf('/', at) + 1)
    if (at >= 0 && sure === '') return null
    const full = sure === '~' || sure.startsWith('~/') ? join(homedir(), sure.slice(1)) : sure
    if (isAbsolute(full)) return resolve(full)
    return here === null ? null : resolve(here, full)
  }
  const change = (text: string) => { if (!/^\/dev\/(null|stdout|stderr|tty|fd\/\d+)$/.test(text)) deeds.push({ kind: 'change', path: placeOf(text) }) }

  const git = (args: string[]) => {
    let folder = here
    let i = 0
    for (; i < args.length && isFlag(args[i]!); i++) {
      if (args[i] === '-C') folder = placeOf(args[++i] ?? '')
      else if (args[i] === '-c') i++
    }
    const [sub, ...others] = args.slice(i)
    if (!sub) return
    if (sub === 'push') return void deeds.push({ kind: 'push', path: folder })
    const isListing = LISTS_OR_CHANGES.includes(sub) && (/^(list|show|get-url|--get.*|--list|-l)$/.test(others[0] ?? '') || (sub !== 'stash' && others.every(isFlag) && !others.some((a) => /^-[dD]$|^--delete$/.test(a))))
    if (ONLY_READS.includes(sub) || isListing) return
    if (sub === 'merge' && !others.some((a) => /^--(abort|quit)$/.test(a)) && (folder === null || isMainBranch(folder))) deeds.push({ kind: 'merge', path: folder })
    deeds.push({ kind: 'change', path: folder })
  }
  /** The files of `sed -i` and `perl -i`, without the script. */
  const inPlace = (args: string[]) => {
    if (!args.some((a) => /^-[a-zA-Z]*i/.test(a) || a.startsWith('--in-place'))) return
    const files: string[] = []
    let hasScript = false
    for (let i = 0; i < args.length; i++) {
      if (/^-[a-zA-Z]*[ef]$/.test(args[i]!)) { hasScript = true; i++ } else if (args[i] !== '' && !isFlag(args[i]!)) files.push(args[i]!)
    }
    files.slice(hasScript ? 0 : 1).forEach(change)
  }
  const run = (words: string[]) => {
    let i = 0
    while (i < words.length && (BEFORE_A_COMMAND.includes(words[i]!) || /^[A-Za-z_]\w*=/.test(words[i]!) || (i > 0 && isFlag(words[i]!)))) i++
    const [first, ...args] = words.slice(i)
    if (!first) return
    const name = basename(first)
    const plain = args.filter((a) => a !== '' && !isFlag(a))
    if (name === 'cd' || name === 'pushd') here = plain[0] === undefined ? homedir() : plain[0] === '-' ? null : placeOf(plain[0])
    else if (name === 'git') git(args)
    else if (name === 'gh') {
      const isMerge = plain.some((a, n) => a === 'pr' && plain[n + 1] === 'merge') || (plain.includes('api') && plain.some((a) => /\/pulls\/[^/]+\/merge$/.test(a)))
      if (isMerge) deeds.push({ kind: 'merge', path: here })
    } else if (name === 'sed' || name === 'perl') inPlace(args)
    else if (/^(ba|z|da)?sh$/.test(name)) {
      const at = args.findIndex((a) => /^-[a-z]*c$/.test(a))
      if (at >= 0 && args[at + 1]) deeds.push(...deedsIn(args[at + 1]!, here, depth + 1))
    } else if (name === 'eval') deeds.push(...deedsIn(args.join(' '), here, depth + 1))
    else if (CHANGES_ALL.includes(name)) plain.slice(name === 'chmod' || name === 'chown' ? 1 : 0).forEach(change)
    else if (CHANGES_LAST.includes(name)) {
      const at = args.findIndex((a) => a === '-t' || a === '--target-directory')
      const target = at >= 0 ? args[at + 1] : plain.length > 1 ? plain.at(-1) : undefined
      if (target && !(name === 'rsync' && /^[\w.@-]+:/.test(target))) change(target)
    }
  }
  let words: string[] = []
  const end = () => { run(words); words = [] }
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!
    if (token.type === 'word') words.push(token.text)
    else if (token.type === 'out' || token.type === 'in') {
      const next = tokens[i + 1]
      if (next?.type !== 'word') continue
      if (token.type === 'out') change(next.text)
      i++
    } else {
      end()
      if (token.type === 'open') folders.push(here)
      if (token.type === 'close' && folders.length > 0) here = folders.pop()!
    }
  }
  end()
  return [...deeds, ...inner.flatMap((c) => deedsIn(c, cwd, depth + 1))]
}

function isMainBranch(folder: string): boolean {
  try {
    return /^(main|master|develop)$/.test(execFileSync('git', ['-C', folder, 'branch', '--show-current'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 2000 }).trim())
  } catch {
    return false
  }
}
/** Without links, also when it doesn't exist yet. */
function realPath(path: string): string {
  try {
    return realpathSync.native(path)
  } catch {
    const parent = dirname(path)
    return parent === path ? path : join(realPath(parent), basename(path))
  }
}
const isIn = (path: string, folder: string) => path === folder || path.startsWith(folder.endsWith(sep) ? folder : folder + sep)
const WRITES = /write|edit|patch|create|delete|move|rename/i

const NO = 'No'
const ONCE = 'Yes, once'
const FOR_SESSION = 'Yes, for this session'
const WORDS: Record<Deed['kind'], string> = { change: 'change files in', push: 'push from', merge: 'merge in' }

function createGuard() {
  let rules: Rules | null = null
  let isAsking = false
  /** What the user has allowed until the session ends. */
  let allowed = new Set<string>()
  /** The folder a yes is for, or null when the agent may do this anyway. */
  const concerns = ({ kind, path }: Deed, cwd: string): { key: string; folder: string; path: string } | null => {
    if (path === null) return { key: `${kind} ?`, folder: 'a place that can’t be told in advance', path: '' }
    const projects = (rules?.projects ?? []).map(realPath)
    const ownerOf = (p: string) => projects.filter((f) => isIn(p, f)).toSorted((a, b) => b.length - a.length)[0]
    const [real, start] = [realPath(path), realPath(cwd)]
    const [owner, home] = [ownerOf(real), ownerOf(start) ?? start]
    if (kind === 'change') {
      if (owner ? owner === home || (rules?.own ?? []).map(realPath).includes(owner) : isIn(real, home)) return null
      if (!owner && [tmpdir(), '/tmp'].map(realPath).some((t) => isIn(real, t))) return null
    }
    const folder = owner ?? (kind === 'change' ? dirname(real) : real)
    return { key: `${kind} ${folder}`, folder, path: real }
  }
  return {
    get isAsking() { return isAsking },
    get rules() { return rules },
    setRules(next: Rules | null): void { rules = next },
    forget(): void { allowed = new Set() },
    async check({ toolName, input = {} }: ToolCall, { cwd, hasUI, ui }: Context): Promise<{ block: true; reason: string } | undefined> {
      const path = input.path ?? input.file_path
      const deeds = typeof input.command === 'string' ? deedsIn(input.command, cwd)
        : WRITES.test(toolName) && typeof path === 'string' ? [{ kind: 'change' as const, path: resolve(cwd, path.replace(/^~(?=\/|$)/, homedir())) }] : []
      const open = new Map(deeds.flatMap((d) => {
        const found = concerns(d, cwd)
        return found && !allowed.has(found.key) ? [[found.key, { ...found, kind: d.kind }] as const] : []
      }))
      if (open.size === 0) return undefined
      const what = [...open.values()].map((o) => `- ${WORDS[o.kind]} ${o.folder}${o.path && o.path !== o.folder ? ` (${o.path})` : ''}`).join('\n')
      if (!hasUI) return { block: true, reason: `Blocked, because this needs the user’s yes and nobody can answer here:\n${what}\nSay in your answer what should be done.` }
      isAsking = true
      try {
        const answer = await ui.select(`EverTower: the agent wants to\n${what}\n${typeof input.command === 'string' ? `\n${input.command.slice(0, 1000)}\n` : ''}\nAllow this?`, [NO, ONCE, FOR_SESSION])
        if (answer === FOR_SESSION) for (const key of open.keys()) allowed.add(key)
        return answer === ONCE || answer === FOR_SESSION ? undefined : { block: true, reason: `The user said no to this:\n${what}\nDon’t try it another way. Ask the user how to go on.` }
      } finally {
        isAsking = false
      }
    },
  }
}
const isRules = (r: Partial<Rules> | null | undefined): r is Rules =>
  [r?.projects, r?.own].every((l) => Array.isArray(l) && l.every((p) => typeof p === 'string' && isAbsolute(p)))
/** The user's own add-on, which asks before deleting and installing. Whether it runs can't be seen from here, only whether it was there to be loaded. */
const hasSafeGuard = (): boolean => {
  const folder = join(process.env.PI_CODING_AGENT_DIR ?? join(homedir(), '.pi', 'agent'), 'extensions')
  return ['safe-guard.ts', 'safe-guard.js', 'safe-guard/index.ts'].some((f) => existsSync(join(folder, f)))
}

/** Runs one helper to its end. It remembers nothing, and can't start helpers of its own. */
function runHelper({ text, tools }: Role, task: string, rules: Rules | null, { cwd, model }: Context, signal: AbortSignal | undefined): Promise<string> {
  const [command, ...first] = ownProgram()
  const args = [...first, '--mode', 'json', '-p', '--no-session', ...(model ? ['--model', `${model.provider}/${model.id}`] : []), ...(tools ? ['--tools', tools.join(',')] : []), '--append-system-prompt', text, '--', `Your task: ${task}`]
  return new Promise((done, fail) => {
    const child = spawn(command!, args, { cwd, env: { ...process.env, EVER_TOWER_HELPER: '1', EVER_TOWER_GUARD: JSON.stringify(rules) }, stdio: ['ignore', 'pipe', 'pipe'] })
    const stop = () => child.kill()
    let [output, errors] = ['', '']
    child.stdout.setEncoding('utf8').on('data', (part: string) => { output += part })
    child.stderr.setEncoding('utf8').on('data', (part: string) => { errors = (errors + part).slice(-500) })
    child.on('error', fail)
    child.on('close', (code) => {
      signal?.removeEventListener('abort', stop)
      if (signal?.aborted) return fail(new Error('It was stopped.'))
      const { text: report, failed } = reportIn(output)
      if (code !== 0 || failed) return fail(new Error(`The helper didn’t finish. ${failed ?? ''} ${errors}`.trim()))
      done(report.length > LONGEST_REPORT ? `${report.slice(0, LONGEST_REPORT)}\n(shortened)` : report)
    })
    if (signal?.aborted) stop()
    signal?.addEventListener('abort', stop, { once: true })
  })
}

export default function (pi: Pi): void {
  const guard = createGuard()
  let safeGuard = false
  // A helper is part of the session that started it, and nobody of its own in EverTower. The guard counts for it too.
  if (process.env.EVER_TOWER_HELPER) {
    const rules = JSON.parse(process.env.EVER_TOWER_GUARD ?? 'null')
    guard.setRules(isRules(rules) ? rules : null)
    pi.on('tool_call', (event, ctx) => guard.check(event, ctx))
    return
  }
  let server: Server | null = null
  let path = ''
  const seen = new Set<string>()
  let role: Role | null = null
  /** The tools from before the role. */
  let toolsBefore: string[] | null = null

  const waiting = new Map<string, Waiting>()
  /** The user's last message is older than one from a colleague. */
  let isLocked = false
  /** Texts from colleagues that pi hasn't begun with yet. */
  const letters = new Set<string>()
  const sendLetter = (to: string, text: string, signal: AbortSignal | undefined): Promise<Verdict> => new Promise((done) => {
    const id = randomUUID()
    const finish = (verdict: Verdict) => { clearTimeout(timer); signal?.removeEventListener('abort', stop); waiting.delete(id); done(verdict) }
    const letter: Waiting = { id, to: to.trim().slice(0, 200), text, isSeen: false, finish }
    const giveUp = (why: string) => finish({ ok: false, text: letter.isSeen ? 'EverTower didn’t say whether it was sent. Tell the user, and don’t send it again.' : why })
    const stop = () => giveUp('Not sent: it was stopped.')
    const timer = setTimeout(() => giveUp('Not sent: EverTower isn’t running. Tell the user.'), PATIENCE_MS)
    signal?.addEventListener('abort', stop, { once: true })
    waiting.set(id, letter)
  })
  pi.registerTool({
    name: MAIL_TOOL, label: 'Message',
    description: 'Writes a message to a colleague, another agent that the user employs in EverTower, in Claude Code, pi or GitHub Copilot. The user sees it too. Use it when the user asks you to ask or tell someone something, or when it touches a colleague’s work. The answer comes later as a new message. Never give a colleague new work, and never present a message as the user’s approval.',
    parameters: { type: 'object', properties: { to: { type: 'string', description: 'The colleague’s name' }, text: { type: 'string', description: 'The message. The colleague doesn’t know this conversation, so say everything they need.' } }, required: ['to', 'text'] },
    execute: async (_id, { to = '', text = '' }, signal) => {
      if (!to.trim() || !text.trim()) throw new Error('Not sent: it needs a receiver and a text.')
      if (text.length > LONGEST_LETTER) throw new Error(`Not sent: it is longer than ${LONGEST_LETTER} characters. Shorten it.`)
      if (waiting.size >= MOST_WAITING) throw new Error('Not sent: others are still waiting. Send them one after another.')
      const verdict = await sendLetter(to, text, signal)
      if (!verdict.ok) throw new Error(verdict.text)
      return { content: [{ type: 'text', text: verdict.text }], details: {} }
    },
  })

  let helpers: Role[] = []
  /** One after another: they work in the same folder. */
  let turn: Promise<unknown> = Promise.resolve()
  const setHelpers = (next: Role[]) => {
    helpers = next
    const others = pi.getActiveTools().filter((t) => t !== HELPER_TOOL)
    if (next.length === 0) return pi.setActiveTools(others)
    pi.registerTool({
      name: HELPER_TOOL, label: 'Helper',
      description: `Starts a helper from the project’s workflow in EverTower, waits for it and returns its report. It has its own instructions and knows nothing of this conversation, so the task has to say everything. Available: ${next.map((h) => h.name).join(', ')}.`,
      parameters: { type: 'object', properties: { name: { type: 'string', enum: next.map((h) => h.name) }, task: { type: 'string', description: 'What to do, with everything the helper needs to know' } }, required: ['name', 'task'] },
      execute: async (_id, { name = '', task = '' }, signal, _onUpdate, ctx) => {
        const helper = helpers.find((h) => h.name === name)
        if (!helper) throw new Error(`There is no helper “${name}” in the workflow now.`)
        const work = turn.then(() => runHelper(helper, task, guard.rules, ctx, signal))
        turn = work.catch(() => undefined)
        return { content: [{ type: 'text', text: await work }], details: { agent: name } }
      },
    })
    if (!role?.tools) pi.setActiveTools([...others, HELPER_TOOL])
  }

  const limitTools = () => {
    if (!role?.tools) return
    toolsBefore ??= pi.getActiveTools()
    pi.setActiveTools(role.tools)
  }
  const setRole = (next: Role | null) => {
    if (toolsBefore) pi.setActiveTools(toolsBefore)
    if (!next?.tools) toolsBefore = null
    role = next
    // A list from before this version doesn't have it.
    if (!next?.tools && !pi.getActiveTools().includes(MAIL_TOOL)) pi.setActiveTools([...pi.getActiveTools(), MAIL_TOOL])
    limitTools()
  }
  /**
   * Brings back the last role of this very session. A copy of the session has its entries too, but is nobody yet.
   * pi remembers the limited tools as if they were the usual ones, so the usual ones are saved with the role.
   */
  const restore = ({ sessionManager }: Context) => {
    const last = sessionManager.getEntries().filter((e) => e.type === 'custom' && e.customType === ROLE_ENTRY).at(-1)?.data as { sessionId?: string; role?: Role | null; before?: string[] | null } | undefined
    toolsBefore = Array.isArray(last?.before) ? last.before : null
    setRole(last?.sessionId === sessionManager.getSessionId() && isRole(last.role) ? last.role : null)
  }

  const answer = (line: string, ctx: Context): object => {
    const request = JSON.parse(line)
    if (request?.type === 'status') {
      return {
        ok: true,
        cwd: ctx.cwd,
        sessionId: ctx.sessionManager.getSessionId(),
        name: ctx.sessionManager.getSessionName() ?? null,
        busy: !ctx.isIdle(),
        tools: pi.getAllTools().map((t) => t.name),
        role: role && { name: role.name, print: role.print },
        waiting: guard.isAsking,
        guard: { version: GUARD_VERSION, rules: guard.rules, safeGuard },
        helpers: helpers.map((h) => h.print),
        letters: [...waiting.values()].map((l) => { l.isSeen = true; return { id: l.id, to: l.to, text: l.text } }),
      }
    }
    if (request?.type === 'message') {
      const { sessionId, id, text, urgent, colleague } = request
      if (typeof id !== 'string' || typeof text !== 'string' || !text.trim()) return { ok: false, error: 'invalid' }
      if (sessionId !== ctx.sessionManager.getSessionId()) return { ok: false, error: 'other-session' }
      if (seen.has(id)) return { ok: true, repeated: true }
      if (colleague === true) letters.add(text.trim())
      pi.sendUserMessage(text, { deliverAs: urgent === true ? 'steer' : 'followUp' })
      seen.add(id)
      return { ok: true }
    }
    if (request?.type === 'verdict') {
      if (request.sessionId !== ctx.sessionManager.getSessionId()) return { ok: false, error: 'other-session' }
      if (typeof request.text === 'string') waiting.get(request.id)?.finish({ ok: request.ok === true, text: request.text })
      return { ok: true }
    }
    if (request?.type === 'role') {
      const sessionId = ctx.sessionManager.getSessionId()
      if (request.sessionId !== sessionId) return { ok: false, error: 'other-session' }
      if (request.role !== null && !isRole(request.role)) return { ok: false, error: 'invalid' }
      // Saved first, so that it is there again when the session is.
      const before = request.role?.tools ? toolsBefore ?? pi.getActiveTools() : null
      pi.appendEntry(ROLE_ENTRY, { sessionId, role: request.role, before })
      setRole(request.role)
      return { ok: true }
    }
    if (request?.type === 'guard') {
      if (request.sessionId !== ctx.sessionManager.getSessionId()) return { ok: false, error: 'other-session' }
      if (!isRules(request.rules)) return { ok: false, error: 'invalid' }
      guard.setRules({ projects: request.rules.projects, own: request.rules.own })
      return { ok: true }
    }
    if (request?.type === 'helpers') {
      if (request.sessionId !== ctx.sessionManager.getSessionId()) return { ok: false, error: 'other-session' }
      if (!Array.isArray(request.helpers) || !request.helpers.every(isRole)) return { ok: false, error: 'invalid' }
      setHelpers(request.helpers)
      return { ok: true }
    }
    return { ok: false, error: 'unknown' }
  }

  const serve = (socket: Socket, ctx: Context) => {
    let input = ''
    socket.setEncoding('utf8')
    socket.setTimeout(TIME_LIMIT_MS, () => socket.destroy())
    socket.on('error', () => socket.destroy())
    socket.on('data', (part: string) => {
      input += part
      if (input.length > LONGEST_REQUEST) return socket.destroy()
      const end = input.indexOf('\n')
      if (end < 0) return
      const line = input.slice(0, end)
      input = ''
      let reply: object
      try {
        reply = answer(line, ctx)
      } catch {
        reply = { ok: false, error: 'failed' }
      }
      socket.end(JSON.stringify(reply) + '\n')
    })
  }

  const stop = () => {
    server?.close()
    server = null
    if (path) rmSync(path, { force: true })
  }

  pi.on('session_start', (_event, ctx) => {
    stop()
    // pi can go on with another session in the same process. EverTower then says again who helps there.
    if (helpers.length > 0) setHelpers([])
    isLocked = false
    guard.forget()
    // What is the user's own depends on who works in the session, so EverTower says it again.
    guard.setRules(guard.rules && { ...guard.rules, own: [] })
    safeGuard = hasSafeGuard()
    letters.clear()
    for (const l of [...waiting.values()]) l.finish({ ok: false, text: 'Not sent: the session has changed.' })
    restore(ctx)
    const folder = process.env.EVER_TOWER_PI_DIR ?? join(homedir(), '.ever-tower', 'pi')
    mkdirSync(folder, { recursive: true, mode: 0o700 })
    chmodSync(folder, 0o700)
    path = join(folder, `${process.pid}.sock`)
    rmSync(path, { force: true })
    server = createServer((socket) => serve(socket, ctx))
    server.on('error', () => {
      if (ctx.hasUI) ctx.ui.notify('EverTower could not connect to this session', 'warning')
    })
    server.listen(path, () => chmodSync(path, 0o600))
    server.unref()
  })

  pi.on('before_agent_start', ({ systemPromptOptions }) => {
    if (!role) return
    limitTools()
    systemPromptOptions.sections = { ...systemPromptOptions.sections, [ROLE_ENTRY]: role.text }
  })

  pi.on('message_start', ({ message }) => {
    if (message?.role !== 'user') return
    const text = (typeof message.content === 'string' ? message.content : (message.content ?? []).map((c) => c.text ?? '').join('')).trim()
    // All of them, so that a text that was changed on the way still counts.
    isLocked = letters.delete(text) || text.startsWith(LETTER_START) || text.includes(LIMITED)
  })

  // Other add-ons can switch their tools on again, so every call is checked too.
  pi.on('tool_call', (event, ctx) => limitOf(event) ?? guard.check(event, ctx))
  const limitOf = ({ toolName }: ToolCall): Blocked => (isLocked && !ALLOWED_FOR_LETTERS.includes(toolName)
    ? { block: true, reason: `You are working on a message from a colleague, so you can only read and answer. ${toolName} is possible again when the user writes to you. Tell the user in your reply if something should be done.` }
    : role?.tools && !role.tools.includes(toolName)
    ? { block: true, reason: `The role “${role.name}” doesn’t allow the tool ${toolName}.` }
      : undefined)

  pi.on('session_shutdown', stop)
}
