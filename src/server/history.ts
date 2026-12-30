import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { Config } from './config.ts'
import { copilotFile } from './copilot.ts'
import { piFolderName, piSessionsDir, sessionIdOf } from './pi.ts'
import type { Tool } from '../shared/tools.ts'

/** Claude Code names a project's folder after its path. */
export const claudeFolderName = (path: string) => path.replace(/[^a-zA-Z0-9]/g, '-')

/**
 * Whether what a session remembers still exists. Without it the session can't be continued.
 * "No" is certain: when something can't be read, the answer is yes, because a wrong "no" would cut someone off from their sessions.
 */
export function createHistory({ claudeDir, pi, copilot }: Pick<Config, 'claudeDir' | 'pi' | 'copilot'>): (tool: Tool, sessionId: string, path: string) => boolean {
  const isThere = (file: string) => statSync(file, { throwIfNoEntry: false }) !== undefined
  const foldersIn = (dir: string) => readdirSync(dir, { withFileTypes: true }).filter((f) => f.isDirectory() || f.isSymbolicLink()).map((f) => join(dir, f.name))

  const inClaude = (sessionId: string, path: string) => {
    const dir = join(claudeDir, 'projects')
    // It is usually where it always was. Otherwise it may have been moved with its project.
    return isThere(join(dir, claudeFolderName(path), `${sessionId}.jsonl`)) || foldersIn(dir).some((f) => isThere(join(f, `${sessionId}.jsonl`)))
  }
  const inPi = (sessionId: string, path: string) => {
    if (!pi) return true
    const dir = piSessionsDir(pi.dir)
    const hasIt = (folder: string) => isThere(folder) && readdirSync(folder).some((f) => f.endsWith('.jsonl') && sessionIdOf(f) === sessionId)
    return hasIt(join(dir, piFolderName(path))) || foldersIn(dir).some(hasIt)
  }
  return (tool, sessionId, path) => {
    try {
      if (tool === 'copilot') return !copilot || isThere(copilotFile(copilot.dir, sessionId))
      return tool === 'pi' ? inPi(sessionId, path) : inClaude(sessionId, path)
    } catch {
      return true
    }
  }
}
