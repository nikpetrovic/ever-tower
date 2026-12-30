import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, realpathSync } from 'node:fs'
import { basename, join } from 'node:path'
import { isAlias, isMap, isNode, isScalar, LineCounter, parseDocument } from 'yaml'

/** Instructions for an agent, as Claude Code keeps them. EverTower only reads these files. */
export interface AgentFile {
  name: string
  description: string
  instructions: string
  /** Null when it may use every tool. */
  tools: string[] | null
  denied: string[]
  path: string
  /** Set when the limits can't be told for sure, with the line and the reason. Nobody may get the role then. */
  unclear?: string
  /** Claude Code doesn't find it yet. */
  unlinked?: true
  /** Why the setup couldn't change that now. */
  setupProblem?: string
  source?: 'included' | 'own'
  /** Copilot doesn't find it: before the setup, or because it is only for Claude Code. */
  notInCopilot?: 'setup' | 'elsewhere'
  copilotSetupProblem?: string
}

/** Where a file really is, so that one found in two ways counts once. */
export const placeOf = (path: string): string => {
  try {
    return realpathSync(path)
  } catch {
    return path
  }
}

const unquote = (text: string) => text.trim().replace(/^(["'])(.*)\1$/, '$2')

/** A comma inside brackets belongs to the tool, as in "Bash(git log, git diff)". */
export const splitList = (text: string): string[] => text.replace(/^\[(.*)\]$/, '$1').split(/,(?![^(]*\))/).map(unquote).filter(Boolean)

const LIMITS = ['tools', 'disallowedTools']
const PLAIN_FIELD = /^(?!(?:tools|disallowedTools)\s*:)([\w-]+):[ \t]+([^\s"'|>[{&*!#].*)$/gm

interface Head { values: Record<string, unknown>; /** Why the limits can't be told for sure. */ unclear?: string }

/** People write descriptions with a colon, which YAML doesn't allow without quotes. Limits are never touched. */
const withQuotes = (head: string) => head.replace(PLAIN_FIELD, (_, name: string, text: string) => `${name}: ${JSON.stringify(text.trim())}`)

function readHead(head: string): Head {
  const parse = (text: string) => {
    const lines = new LineCounter()
    // The line with the first "---" comes before.
    return { doc: parseDocument(text, { lineCounter: lines }), lineAt: (offset: number) => lines.linePos(offset).line + 1 }
  }
  const strict = parse(head)
  const { doc, lineAt } = strict.doc.errors.length > 0 ? parse(withQuotes(head)) : strict
  const unreadable = (line: number): Head => ({ values: { name: unquote(/^\s*["']?name["']?\s*:(.*?)(?:\s#.*)?$/m.exec(head)?.[1] ?? '') }, unclear: `Line ${line}: this can’t be read as YAML.` })
  const [error] = doc.errors
  if (error) return unreadable((error.linePos?.[0].line ?? 1) + 1)
  if (!isMap(doc.contents)) return unreadable(2)
  let values: Record<string, unknown>
  try {
    values = doc.toJS() as Record<string, unknown>
  } catch {
    // Such as a reference to something that isn't there.
    const alias = doc.contents.items.find((p) => isAlias(p.value))
    return unreadable(alias && isNode(alias.value) ? lineAt(alias.value.range![0]) : 2)
  }
  for (const { key } of doc.contents.items) {
    const at = (text: string): Head => ({ values, unclear: `Line ${isNode(key) && key.range ? lineAt(key.range[0]) : 2}: ${text}` })
    const name = isScalar(key) ? String(key.value) : ''
    // Other letters can look exactly like the ones of "tools".
    if (!/^[\w -]+$/.test(name)) return at('this isn’t a plain setting. Write its name in plain letters.')
    if (LIMITS.includes(name)) {
      const items = listOf(values[name])
      if (items === null) return at(`“${name}” has to be a list of tools.`)
      if (name === 'disallowedTools' && !Array.isArray(values[name]) && items.length === 0) return at('“disallowedTools” is empty.')
    } else if (/tool/i.test(name)) {
      return at(`“${name}” isn’t a known setting. Write “tools” for the allowed tools, or “disallowedTools” for the forbidden ones.`)
    }
  }
  return { values }
}

/** Null when it is no list of tools. Nothing at all is an empty list. */
function listOf(value: unknown): string[] | null {
  if (value === null || value === undefined) return []
  if (typeof value === 'string') return splitList(value)
  // YAML also splits at a comma inside brackets, so the parts are put together first.
  return Array.isArray(value) && value.every((v) => typeof v === 'string') ? splitList(value.join(', ')) : null
}

/** Nobody gets the role from such a file, and no other file takes its place unnoticed. No tools is a second safeguard. */
const unclearFile = (path: string, unclear: string, name = basename(path, '.md')): AgentFile => ({ name, description: '', instructions: '', tools: [], denied: [], path, unclear })

/** Null for a text that isn't meant to be an agent. */
export function parseAgentFile(content: string, path: string): AgentFile | null {
  const text = content.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  if (!/^---[ \t]*\n/.test(text)) return null
  const [, head, body] = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n([\s\S]*))?$/.exec(text) ?? []
  if (head === undefined) return unclearFile(path, 'Line 1: the settings don’t end with “---”.')
  const { values, unclear } = readHead(head)
  const name = typeof values.name === 'string' && values.name ? values.name : undefined
  if (unclear) return unclearFile(path, unclear, name)
  if (!name) return unclearFile(path, 'Line 2: the name is missing.')
  const instructions = body?.trim()
  if (!instructions) return unclearFile(path, 'Line 2: there are no instructions below the settings.', name)
  return {
    name, instructions, path, description: typeof values.description === 'string' ? values.description.trim() : '',
    tools: !('tools' in values) || values.tools === '*' ? null : listOf(values.tools) ?? [], denied: listOf(values.disallowedTools) ?? [],
  }
}

/** Two files with the same print ask for the same thing. */
export const printOf = ({ name, instructions, tools, denied }: AgentFile): string => createHash('sha256').update(JSON.stringify([name, instructions, tools, denied])).digest('hex')

/** Missing folders, broken links and folders called "x.md" are no agents, and no problem either. */
const NOTHING_THERE = ['ENOENT', 'ENOTDIR', 'EISDIR']

/** Every file, also when two have the same name. One bad file doesn't hide the others. */
export function readAgentFiles(dirs: string[], onProblem: (path: string, reason: string) => void = () => {}): AgentFile[] {
  const attempt = <T>(path: string, work: () => T, otherwise: T | null = null): T | null => {
    try {
      return work()
    } catch (error) {
      const { code, message } = error as NodeJS.ErrnoException
      if (code && NOTHING_THERE.includes(code)) return null
      onProblem(path, message)
      return otherwise
    }
  }
  return dirs.flatMap((dir) => (attempt(dir, () => readdirSync(dir)) ?? []).filter((f) => f.endsWith('.md')).toSorted().flatMap((f) => {
    const path = join(dir, f)
    return attempt(path, () => parseAgentFile(readFileSync(path, 'utf8'), path), unclearFile(path, 'nothing can be read.')) ?? []
  }))
}
