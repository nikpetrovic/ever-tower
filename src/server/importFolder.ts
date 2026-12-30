import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { FoundFile, ImportState } from '../shared/imports.ts'
import type { Tool } from '../shared/tools.ts'
import type { TowerEvent } from '../shared/types.ts'
import { checkImport, MOST_BYTES } from './importFile.ts'
import { folderProblem } from './places.ts'
import type { Store } from './store.ts'

const LOOK_EVERY_MS = 2000
const MOST_FILES = 100
interface Known { stamp: string; text: string | null; hash: string; name: string | null; problem: string | null }
interface Deps { dir: string; store: Store; ai: () => Tool | null }
export type ImportFolder = ReturnType<typeof createImportFolder>
export const hashOf = (text: string): string => createHash('sha256').update(text).digest('hex')

/** Watches the folder for workflows. A file is only read and shown: nothing in it is used before the user saves it. */
export function createImportFolder({ dir, store, ai }: Deps) {
  const listeners = new Set<(event: TowerEvent) => void>()
  let known = new Map<string, Known>()
  let problem: string | null = null
  let shown = ''
  let timer: NodeJS.Timeout | undefined

  const read = (file: string): Known | null => {
    const path = join(dir, file)
    // A link could lead to any other file.
    const info = lstatSync(path, { throwIfNoEntry: false })
    if (!info?.isFile()) return null
    const stamp = `${info.mtimeMs} ${info.size} ${info.ino}`
    const before = known.get(file)
    if (before?.stamp === stamp) return before
    if (info.size > MOST_BYTES) return { stamp, text: null, hash: stamp, name: null, problem: 'The file is too large.' }
    try {
      const text = readFileSync(path, 'utf8')
      const { draft, problems } = checkImport(text)
      return { stamp, text, hash: hashOf(text), name: draft?.name || null, problem: problems[0] ?? null }
    } catch {
      return { stamp, text: null, hash: stamp, name: null, problem: 'EverTower can’t open the file.' }
    }
  }
  const files = (): FoundFile[] => [...known].map(([file, { hash, name, problem }]) => {
    const used = store.importOf(file)
    const workflow = used && store.workflows().some((w) => w.id === used.workflow) ? used.workflow : null
    return { file, hash, name, problem, workflow, state: !workflow ? 'new' : used!.hash === hash ? 'used' : 'changed' }
  })
  const state = (): ImportState => ({ dir, files: files(), problem, ai: ai() })
  const look = (): void => {
    try {
      problem = folderProblem('workflows', dir)
      const names = problem ? [] : readdirSync(dir).filter((f) => f.endsWith('.md') && !f.startsWith('.')).toSorted().slice(0, MOST_FILES)
      known = new Map(names.flatMap((f) => { const found = read(f); return found ? [[f, found] as const] : [] }))
    } catch (error) {
      problem = `EverTower can’t open ${dir}: ${(error as Error).message}`
      known = new Map()
    }
    const next = JSON.stringify(state())
    if (next === shown) return
    shown = next
    listeners.forEach((fn) => fn({ type: 'imports', imports: state() }))
  }
  return {
    state,
    look,
    /** What is in a file now, and what it said when its workflow was saved. */
    textOf(file: string): { text: string; before: string | null } | null {
      const text = known.get(file)?.text
      return text == null ? null : { text, before: store.importOf(file)?.text ?? null }
    },
    /** From now on this workflow belongs to the file. False when the file says something else by now. */
    use(file: string, hash: string, workflow: string): boolean {
      const found = known.get(file)
      if (found?.text == null || found.hash !== hash) return false
      store.saveImport({ file, hash, text: found.text, workflow })
      look()
      return true
    },
    subscribe(fn: (event: TowerEvent) => void): () => void { listeners.add(fn); return () => { listeners.delete(fn) } },
    start(): void {
      try {
        mkdirSync(dir, { recursive: true, mode: 0o700 })
      } catch (error) {
        console.error(`The folder for workflows couldn’t be created: ${(error as Error).message}`)
      }
      look()
      timer = setInterval(look, LOOK_EVERY_MS)
    },
    stop: (): void => clearInterval(timer),
  }
}
