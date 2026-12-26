import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** Instructions for an agent, as Claude Code keeps them. EverTower only reads these files. */
export interface AgentFile {
  name: string
  description: string
  instructions: string
  /** Null when it may use every tool. */
  tools: string[] | null
  denied: string[]
  path: string
}

const unquote = (text: string) => text.trim().replace(/^(["'])(.*)\1$/, '$2')

/** A comma inside brackets belongs to the tool, as in "Bash(git log, git diff)". */
const splitList = (text: string): string[] => text.replace(/^\[(.*)\]$/, '$1').split(/,(?![^(]*\))/).map(unquote).filter(Boolean)

/** The few fields that are needed, from the lines between the two "---". Undefined when a field is missing. */
function fieldOf(lines: string[], name: string): { text: string; items: string[] } | undefined {
  const index = lines.findIndex((l) => l.startsWith(`${name}:`))
  if (index < 0) return undefined
  const text = unquote(lines[index]!.slice(name.length + 1))
  const below = lines.slice(index + 1).filter((l) => !/^\s*(?:#.*)?$/.test(l))
  const end = below.findIndex((l) => !/^\s*- /.test(l))
  const items = text === '' ? below.slice(0, end < 0 ? undefined : end).map((l) => unquote(l.replace(/^\s*- /, ''))) : splitList(text)
  return { text, items }
}

export function parseAgentFile(content: string, path: string): AgentFile | null {
  const [, head, body] = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n([\s\S]*))?$/.exec(content) ?? []
  const lines = head?.split(/\r?\n/) ?? []
  const name = fieldOf(lines, 'name')?.text
  const instructions = body?.trim()
  if (!name || !instructions) return null
  const tools = fieldOf(lines, 'tools')
  return {
    name, instructions, path, description: fieldOf(lines, 'description')?.text ?? '',
    tools: !tools || tools.text === '*' ? null : tools.items, denied: fieldOf(lines, 'disallowedTools')?.items ?? [],
  }
}

/** Missing folders, broken links and folders called "x.md" are no agents, and no problem either. */
const NOTHING_THERE = ['ENOENT', 'ENOTDIR', 'EISDIR']

/** Of two agents with the same name, the one in the first folder counts. One bad file doesn't hide the others. */
export function readAgentFiles(dirs: string[], onProblem: (path: string, reason: string) => void = () => {}): AgentFile[] {
  const attempt = <T>(path: string, work: () => T): T | null => {
    try {
      return work()
    } catch (error) {
      const { code, message } = error as NodeJS.ErrnoException
      if (!code || !NOTHING_THERE.includes(code)) onProblem(path, message)
      return null
    }
  }
  const files = dirs.flatMap((dir) => (attempt(dir, () => readdirSync(dir)) ?? []).filter((f) => f.endsWith('.md')).toSorted().flatMap((f) => {
    const path = join(dir, f)
    return attempt(path, () => parseAgentFile(readFileSync(path, 'utf8'), path)) ?? []
  }))
  return files.filter((f, i) => files.findIndex((x) => x.name === f.name) === i)
}
