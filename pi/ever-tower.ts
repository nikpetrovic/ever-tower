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
type Mark = 'end' | 'pipe' | 'open' | 'close' | 'out' | 'in' | 'here'
/** `inner` is a command inside another one, as in `$(…)`. `body` is the text after `<<`. */
type Token = { type: 'word' | 'inner'; text: string } | { type: 'body'; text: string; isPlain: boolean } | { type: Mark }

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

/** The commands in a text where a shell only looks for `$(…)` and backticks. */
function commandsInText(text: string): string[] {
  const found: string[] = []
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\\') i++
    else if (text.startsWith('$(', i)) { const end = closing(text, i + 2); found.push(text.slice(i + 2, end)); i = end }
    else if (text[i] === '`') { const end = text.indexOf('`', i + 1); if (end < 0) break; found.push(text.slice(i + 1, end)); i = end }
  }
  return found
}
/** A calculation without commands in it, where `<<` and `>` mean something else. */
const SUM = /^\(\((?:[^()`]|(?<!\$)\([^()`]*\))*\)\)/

/** Splits a command like a shell does. */
function tokensOf(command: string): Token[] {
  const tokens: Token[] = []
  const known = new Map<string, string>()
  const heredocs: { mark: string; body: { type: 'body'; text: string; isPlain: boolean } }[] = []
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
  const mark = (type: Mark) => {
    endWord()
    tokens.push({ type })
    if (type !== 'out' && type !== 'in' && type !== 'here') isStart = true
  }
  const expand = () => {
    const [sum] = SUM.exec(command.slice(i + 1)) ?? []
    if (sum) { i += 1 + sum.length; return add(UNKNOWN) }
    if (command[i + 1] === '(') {
      const end = closing(command, i + 2)
      tokens.push({ type: 'inner', text: command.slice(i + 2, end) })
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
    tokens.push({ type: 'inner', text: command.slice(i + 1, end < 0 ? undefined : end) })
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
  const readHeredocs = () => {
    for (const { mark, body } of heredocs.splice(0)) {
      while (i < command.length) {
        const end = command.indexOf('\n', i)
        const line = command.slice(i, end < 0 ? undefined : end)
        i = end < 0 ? command.length : end + 1
        if (line.trim() === mark) break
        body.text += `${line}\n`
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
    else if (c === '\n') { mark('end'); i++; readHeredocs() }
    else if (/\s/.test(c)) { endWord(); i++ }
    else if (rest.startsWith('<<<')) { mark('here'); i += 3 }
    else if (heredoc) {
      endWord()
      const body = { type: 'body' as const, text: '', isPlain: heredoc[1] !== '' }
      tokens.push(body)
      heredocs.push({ mark: heredoc[2]!, body })
      i += heredoc[0].length
    }
    else if (/^[<>]\(/.test(rest)) { const end = closing(command, i + 2); tokens.push({ type: 'inner', text: command.slice(i + 2, end) }); add(UNKNOWN); i = end + 1 }
    else if (c === '<') { mark('in'); i++ }
    else if (c === '>' || rest.startsWith('&>')) {
      // The number before it says which output is meant.
      if (word !== null && /^\d+$/.test(word)) word = null
      const [arrow] = /^(?:&>>?|>>|>\||>)/.exec(rest)!
      i += arrow.length
      const [copy] = /^&(\d+|-)/.exec(command.slice(i, i + 20)) ?? []
      if (copy) { endWord(); i += copy.length } else { if (command[i] === '&') i++; mark('out') }
    }
    else if (word === null && SUM.test(command.slice(i))) { i += SUM.exec(command.slice(i))![0].length; add(UNKNOWN) }
    else if (c === '(') { mark('open'); i++ }
    else if (c === ')') { mark('close'); i++ }
    else if (rest.startsWith('||')) { mark('end'); i += 2 }
    else if (c === '|') { mark('pipe'); i += rest.startsWith('|&') ? 2 : 1 }
    else if (c === ';' || c === '&') { mark('end'); i++ }
    else { add(c); i++ }
  }
  endWord()
  return tokens
}

/** Words before a command, and those of their flags that have a value after them. */
const BEFORE_A_COMMAND: Record<string, string> = {
  if: '', then: '', else: '', elif: '', do: '', while: '', until: '', '!': '', '{': '', command: '', nohup: '', export: '', exec: 'a', doas: 'Cu',
  time: 'fo', sudo: 'CDRTUghpu', env: 'CPSu', xargs: 'EIJLPRSadns', nice: 'n', timeout: 'ks', stdbuf: 'eio', caffeinate: 'tw',
}
const CHANGES_ALL = ['touch', 'mkdir', 'rmdir', 'rm', 'unlink', 'tee', 'truncate', 'mv', 'chmod', 'chown']
const CHANGES_LAST = ['cp', 'ln', 'install', 'rsync']
const HANDLED = ['cd', 'pushd', 'git', 'gh', 'sed', 'perl', 'sh', 'bash', 'zsh', 'dash', 'eval', 'find', 'dd', ...CHANGES_ALL, ...CHANGES_LAST]
const GIT_READS = ['status', 'log', 'diff', 'show', 'fetch', 'ls-files', 'ls-remote', 'ls-tree', 'rev-parse', 'rev-list', 'blame', 'grep', 'cat-file', 'describe', 'shortlog', 'merge-base', 'merge-tree', 'for-each-ref', 'show-ref', 'reflog', 'help', 'version', 'range-diff', 'name-rev', 'cherry', 'check-ignore', 'check-attr', 'count-objects', 'fsck', 'var', 'whatchanged']
const GIT_CHANGES = ['add', 'am', 'apply', 'archive', 'bisect', 'checkout', 'cherry-pick', 'clean', 'clone', 'commit', 'commit-tree', 'format-patch', 'gc', 'hash-object', 'init', 'maintenance', 'merge', 'mv', 'notes', 'prune', 'pull', 'rebase', 'repack', 'replace', 'reset', 'restore', 'revert', 'rm', 'sparse-checkout', 'submodule', 'switch', 'symbolic-ref', 'update-index', 'update-ref', 'write-tree']
const LISTS_OR_CHANGES = ['branch', 'tag', 'remote', 'worktree', 'config', 'stash']
const GIT_FLAGS_WITH_VALUE = ['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--config-env', '--super-prefix', '--attr-source']
const GIT_FLAGS = /^(-[pPvh]|--(paginate|no-pager|bare|no-replace-objects|no-lazy-fetch|no-optional-locks|no-advice|(literal|glob|noglob|icase)-pathspecs|(exec|html|man|info)-path(=.*)?|version|help))$/
/** Flags with a value after them, where the other words are places. */
const GIT_VALUES: Record<string, string[]> = {
  clone: ['-b', '--branch', '-o', '--origin', '-c', '--config', '-u', '--upload-pack', '-j', '--jobs', '--depth', '--reference', '--reference-if-able', '--separate-git-dir', '--shallow-since', '--shallow-exclude', '--template', '--filter', '--server-option', '--bundle-uri', '--revision', '--ref-format'],
  init: ['-b', '--initial-branch', '--template', '--separate-git-dir', '--object-format', '--ref-format'],
  worktree: ['-b', '-B', '--reason'],
}
const withoutFlags = (args: string[], withValue: string[]) => args.filter((a, n) => !isFlag(a) && !withValue.includes(args[n - 1] ?? ''))
const SHELL_VALUES = ['-o', '+o', '-O', '+O', '--rcfile', '--init-file']
/** Commands that name only files below the places they were given. */
const NAMES_FILES = ['find', 'fd', 'ls', 'grep', 'egrep', 'rg', 'git', 'echo', 'printf', 'sort', 'uniq', 'head', 'tail', 'tr', 'sed', 'awk', 'cut']
/** The short form of flags that change the folder or the command. */
const LONG_FLAGS: Record<string, string> = { 'env --chdir': 'C', 'env --split-string': 'S', 'env --unset': 'u', 'sudo --chdir': 'D', 'sudo --user': 'u', 'sudo --group': 'g' }
const MAIN = /^(?:(?:refs\/heads\/|origin\/))?(main|master|develop)$/
const NOWHERE: Deed = { kind: 'change', path: null }
const isFlag = (text: string) => text.startsWith('-') && text !== '-'

/** What a command does outside of reading, as far as it can be seen. Relative paths begin at `cwd`. */
export const deedsIn = (command: string, cwd: string | null): Deed[] => read(command, { here: cwd, branches: new Map(), gitPlaces: new Map() }, 0)

/** What a command leaves behind for those after it. `branches` says whether a folder is on a main branch after a checkout. */
interface ShellState { here: string | null; branches: Map<string | null, boolean>; gitPlaces: Map<string, string> }
function read(command: string, state: ShellState, depth: number): Deed[] {
  if (depth > 4) return [NOWHERE]
  const deeds: Deed[] = []
  const groups: { here: string | null; fed: string | null | undefined }[] = []
  const { branches, gitPlaces } = state
  let here = state.here
  const placeOf = (text: string, base = here): string | null => {
    const at = text.indexOf(UNKNOWN)
    const sure = at < 0 ? text : text.slice(0, text.lastIndexOf('/', at) + 1)
    if (at >= 0 && sure === '') return null
    const full = sure === '~' || sure.startsWith('~/') ? join(homedir(), sure.slice(1)) : sure
    if (isAbsolute(full)) return resolve(full)
    return base === null ? null : resolve(base, full)
  }
  const change = (text: string) => { if (!/^\/dev\/(null|stdout|stderr|tty|fd\/\d+)$/.test(text)) deeds.push({ kind: 'change', path: placeOf(text) }) }
  const inside = (text: string, places = gitPlaces) => { deeds.push(...read(text, { here, branches: new Map(branches), gitPlaces: new Map(places) }, depth + 1)) }

  const git = (args: string[], places: Map<string, string>) => {
    let folder = here
    const set = (name: string, value: string) => { places.set(name, value) }
    let i = 0
    for (; i < args.length && isFlag(args[i]!); i++) {
      const [, flag = args[i]!, joined] = /^(--[\w-]+)=([\s\S]*)$/.exec(args[i]!) ?? []
      if (!GIT_FLAGS_WITH_VALUE.includes(flag)) {
        if (!GIT_FLAGS.test(args[i]!)) deeds.push(NOWHERE)
        continue
      }
      const value = joined ?? args[++i] ?? ''
      if (flag === '-C') folder = placeOf(value, folder)
      else if (flag === '--git-dir') set('GIT_DIR', value)
      else if (flag === '--work-tree') set('GIT_WORK_TREE', value)
      // An alias can be any command.
      else if (/^(-c|--config-env)$/.test(flag) && /^alias\./i.test(value)) return void deeds.push(NOWHERE)
    }
    const [tree, store] = [places.get('GIT_WORK_TREE'), places.get('GIT_DIR')?.replace(/\/?\.git\/?$/, '')]
    // The history can be in another folder than the files.
    const repo = store === undefined ? folder : placeOf(store || '.', folder)
    if (tree !== undefined) folder = placeOf(tree, folder)
    const changeIn = (...paths: (string | null)[]) => { for (const path of new Set(paths)) deeds.push({ kind: 'change', path }) }
    const [sub, ...others] = args.slice(i)
    if (!sub) return
    const plain = withoutFlags(others, GIT_VALUES[sub] ?? [])
    const isOnMain = () => repo === null || (branches.get(repo) ?? isMainBranch(repo))
    if (sub === 'push') return void deeds.push({ kind: 'push', path: repo })
    others.forEach((a, n) => { const [, value] = /^--separate-git-dir(?:=(.*))?$/.exec(a) ?? []; if (a.startsWith('--separate-git-dir')) changeIn(placeOf(value ?? others[n + 1] ?? '', folder)) })
    if (sub === 'worktree' && others[0] === 'add' && plain[1]) changeIn(placeOf(plain[1], folder))
    if ((sub === 'clone' && plain[1]) || (sub === 'init' && plain[0])) return changeIn(placeOf(plain.at(-1)!, folder))
    const isListing = LISTS_OR_CHANGES.includes(sub) && (/^(list|show|get-url|--get.*|--list|-l)$/.test(others[0] ?? '') || (sub !== 'stash' && others.every(isFlag) && !others.some((a) => /^-[dD]$|^--delete$/.test(a))))
    if (GIT_READS.includes(sub) || isListing) return
    if (!GIT_CHANGES.includes(sub) && !LISTS_OR_CHANGES.includes(sub)) return void deeds.push(NOWHERE)
    const isMerge = (sub === 'merge' && !others.some((a) => /^--(abort|quit)$/.test(a))) || (sub === 'pull' && plain.slice(1).some((b) => !MAIN.test(b)))
    if (isMerge && isOnMain()) deeds.push({ kind: 'merge', path: repo })
    // With `--`, only files are brought back.
    if ((sub === 'checkout' || sub === 'switch') && !others.includes('--') && others.length > 0) {
      const target = others.find((a) => a === '-' || !isFlag(a))
      const isNew = others.some((a) => /^-[bBcC]$|^--(create|force-create|orphan)$/.test(a))
      if (target === undefined || target === '-' || target.includes(UNKNOWN) || MAIN.test(target)) branches.set(repo, true)
      // Otherwise it may be the name of a file, and the branch stays.
      else if (isNew || sub === 'switch' || (plain.length === 1 && repo !== null && hasBranch(repo, target))) branches.set(repo, false)
    }
    changeIn(folder, repo)
  }
  /** The files of `sed -i` and `perl -i`, without the script. */
  const inPlace = (args: string[]): string[] | null => {
    if (!args.some((a) => /^-[a-zA-Z]*i/.test(a) || a.startsWith('--in-place'))) return null
    const files: string[] = []
    let hasScript = false
    for (let i = 0; i < args.length; i++) {
      if (/^-[a-zA-Z]*[ef]$/.test(args[i]!)) { hasScript = true; i++ } else if (args[i] !== '' && !isFlag(args[i]!)) files.push(args[i]!)
    }
    return files.slice(hasScript ? 0 : 1)
  }
  /** What the command gets to read: a text, something unknown from another command, or nothing. */
  let fed: string | null | undefined
  /** The paths named earlier in the same row of pipes, which `xargs` may pass on. */
  let named: (string | null)[] = []

  const find = (args: string[], places: Map<string, string>) => {
    const given: string[] = []
    let from = 0
    for (; /^-([HLPEXdsx]+|O\d*|D|f|-)$/.test(args[from] ?? ''); from++) {
      if (args[from] === '-f') given.push(args[++from] ?? '')
      else if (args[from] === '-D') from++
    }
    const first = args.findIndex((a, n) => n >= from && (isFlag(a) || a === '(' || a === '!'))
    const start = [...given, ...args.slice(from, first < 0 ? undefined : first)]
    const roots = start.length > 0 ? start : ['.']
    if (args.includes('-delete')) roots.forEach(change)
    args.forEach((a, at) => {
      if (!/^-(exec|ok)(dir)?$/.test(a)) return
      const rest = args.slice(at + 1)
      const end = rest.findIndex((w) => w === ';' || w === '+')
      for (const root of roots) run(rest.slice(0, end < 0 ? undefined : end).map((w) => w.replaceAll('{}', root)), places)
    })
  }
  const run = (words: string[], outer = new Map(gitPlaces)): void => {
    const places = new Map(outer)
    const before = here
    let i = 0
    let isWrapped = false
    let isFromList = false
    for (; i < words.length; i++) {
      const word = words[i]!
      const [, name, value] = /^([A-Za-z_]\w*)=([\s\S]*)$/.exec(word) ?? []
      if (name) { if (/^GIT_(DIR|WORK_TREE)$/.test(name)) places.set(name, value!); continue }
      const takes = Object.hasOwn(BEFORE_A_COMMAND, word) ? BEFORE_A_COMMAND[word]! : null
      if (takes === null) break
      isWrapped ||= takes !== ''
      isFromList ||= word === 'xargs'
      while (isFlag(words[i + 1] ?? '')) {
        const [, long, joined] = /^(--[\w-]+)(?:=([\s\S]*))?$/.exec(words[++i]!) ?? []
        const at = long ? -1 : [...words[i]!].findIndex((c, n) => n > 0 && takes.includes(c))
        const letter = long ? LONG_FLAGS[`${word} ${long}`] : words[i]![at]
        if (at < 0 && !letter) continue
        const given = (long ? joined : words[i]!.slice(at + 1) || undefined) ?? words[++i] ?? ''
        if (word === 'env' && letter === 'S') return inside([given, ...words.slice(i + 1)].join(' '), places)
        if ((word === 'env' && letter === 'C') || (word === 'sudo' && letter === 'D')) here = placeOf(given)
      }
      if (word === 'timeout') i++
    }
    if (i >= words.length) { for (const [k, v] of places) gitPlaces.set(k, v); here = before; return }
    // A flag that isn't known here may have a value, which looks like the command.
    if (isWrapped && !HANDLED.includes(basename(words[i]!))) {
      const at = words.findIndex((w, n) => n > i && HANDLED.includes(basename(w)))
      if (at > 0) i = at
    }
    const name = basename(words[i]!)
    const args = words.slice(i + 1)
    const plain = args.filter((a) => a !== '' && !isFlag(a))
    const list = isFromList ? ['.', ...named] : []
    const changeAll = (paths: (string | null)[]) => paths.forEach((p) => (p === null ? deeds.push(NOWHERE) : change(p)))
    if (name === 'cd' || name === 'pushd') { here = plain[0] === undefined ? homedir() : plain[0] === '-' ? null : placeOf(plain[0]); return }
    if (name === 'git') git(args, places)
    else if (name === 'gh') {
      const isMerge = plain.some((a, n) => a === 'pr' && plain[n + 1] === 'merge') || (plain.includes('api') && plain.some((a) => /\/pulls\/[^/]+\/merge$/.test(a)))
      if (isMerge) deeds.push({ kind: 'merge', path: here })
    } else if (name === 'sed' || name === 'perl') { const files = inPlace(args); if (files) changeAll([...files, ...list]) }
    else if (/^(ba|z|da)?sh$/.test(name)) {
      const at = args.findIndex((a) => /^-[a-z]*c$/.test(a))
      const [script] = withoutFlags(args, SHELL_VALUES).filter((a) => a !== '-' && a !== '+o' && a !== '+O')
      const isReading = script === undefined || /^\/dev\/(stdin|fd\/0)$/.test(script) || args.some((a) => /^-[a-z]*s$/.test(a))
      if (at >= 0) inside(args[at + 1] ?? '', places)
      else if (fed !== undefined && isReading) { if (fed === null) deeds.push(NOWHERE); else inside(fed, places) }
    } else if (name === 'eval') {
      const after = { here, branches, gitPlaces }
      deeds.push(...read(args.join(' '), after, depth + 1))
      here = after.here
      return
    }
    else if (name === 'find') find(args, places)
    else if (name === 'dd') args.filter((a) => a.startsWith('of=')).forEach((a) => change(a.slice(3)))
    else if (CHANGES_ALL.includes(name)) changeAll([...plain.slice(name === 'chmod' || name === 'chown' ? 1 : 0), ...list])
    else if (CHANGES_LAST.includes(name)) {
      const at = args.findIndex((a) => a === '-t' || a === '--target-directory')
      const target = at >= 0 ? args[at + 1] : plain.length > 1 || isFromList ? plain.at(-1) : undefined
      if (target && !(name === 'rsync' && /^[\w.@-]+:/.test(target))) change(target)
    }
    here = before
  }
  let words: string[] = []
  let next: 'out' | 'in' | 'here' | null = null
  const end = (isPipe = false) => {
    run(words)
    const isUnsure = words.length > 0 && (!NAMES_FILES.includes(basename(words[0]!)) || words.some((w) => w.includes(UNKNOWN)))
    named = isPipe ? [...named, ...words.filter((w) => !isFlag(w) && !w.includes(UNKNOWN) && /^[.~]{1,2}$|\//.test(w)), ...(isUnsure ? [null] : [])] : []
    // `cat` passes on what it gets.
    if (!isPipe) fed = groups.at(-1)?.fed
    else if (!(words[0] === 'cat' && words.length === 1 && typeof fed === 'string')) fed = null
    words = []
    next = null
  }
  for (const token of tokensOf(command)) {
    if (token.type === 'word') {
      if (next === 'out') change(token.text)
      else if (next === 'in') fed = null
      else if (next === 'here') fed = token.text
      else words.push(token.text)
      next = null
    } else if (token.type === 'inner') inside(token.text)
    else if (token.type === 'body') {
      fed = token.text
      if (!token.isPlain) commandsInText(token.text).forEach((c) => inside(c))
    } else if (token.type === 'out' || token.type === 'in' || token.type === 'here') next = token.type
    else {
      // A group gets what was sent to it.
      const given = fed
      end(token.type === 'pipe')
      if (token.type === 'open') { groups.push({ here, fed: given }); fed = given }
      if (token.type === 'close' && groups.length > 0) { here = groups.pop()!.here; fed = groups.at(-1)?.fed }
    }
  }
  end()
  state.here = here
  return deeds
}

function hasBranch(folder: string, name: string): boolean {
  try {
    execFileSync('git', ['-C', folder, 'show-ref', '--verify', '--quiet', `refs/heads/${name}`], { stdio: 'ignore', timeout: 2000 })
    return true
  } catch {
    return false
  }
}
function isMainBranch(folder: string): boolean {
  try {
    return /^(main|master|develop)$/.test(execFileSync('git', ['-C', folder, 'branch', '--show-current'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 2000 }).trim())
  } catch {
    // Better one question too many.
    return true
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
      // A yes for the session to an unknown place would be one for every place.
      const isKnown = [...open.values()].every((o) => o.path !== '')
      isAsking = true
      try {
        const answer = await ui.select(`EverTower: the agent wants to\n${what}\n${typeof input.command === 'string' ? `\n${input.command.slice(0, 1000)}\n` : ''}\nAllow this?`, isKnown ? [NO, ONCE, FOR_SESSION] : [NO, ONCE])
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
