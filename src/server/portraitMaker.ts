import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { accessSync, constants, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { withoutSecrets } from '../shared/mask.ts'
import { createdIsMan } from '../shared/portraits.ts'
import type { PortraitState } from '../shared/types.ts'
import { extensionOf } from './images.ts'

export type PortraitMaker = ReturnType<typeof createPortraitMaker>
/** One picture, or in words for the user why there is none. */
export type Draw = (prompt: string, signal: AbortSignal) => Promise<{ picture: Buffer } | { problem: string }>

/** Three men and three women. */
const ORDER = [true, false, true, false, true, false]
/** Nobody has had these. Older ones make room for new ones. */
const MOST_UNUSED = 24
const TIME_LIMIT_MS = 5 * 60_000
const MOST_BYTES = 20 * 1024 * 1024
const LONGEST_REASON = 200

const AGES = ['about 28', 'about 34', 'about 40', 'about 47', 'about 55', 'about 62']
const LOOKS = ['short dark hair', 'curly brown hair', 'blond hair', 'grey hair', 'black hair', 'red hair', 'glasses and brown hair']
const ORIGINS = ['Northern European', 'Mediterranean', 'East Asian', 'South Asian', 'West African', 'Latin American', 'Middle Eastern']
const PLACES = ['a plain light background', 'a softly blurred office', 'a softly blurred garden', 'a plain light blue background']
const any = (list: string[]) => list[Math.floor(Math.random() * list.length)]!
export const promptFor = (isMan: boolean): string => [
  `Generate exactly one image with your image generation tool: a realistic head-and-shoulders portrait photo of an invented ${isMan ? 'man' : 'woman'}, ${any(AGES)} years old, of ${any(ORIGINS)} descent, with ${any(LOOKS)}, a friendly smile and everyday clothes, in front of ${any(PLACES)}.`,
  'Square, the face in the middle, no text. The person must not resemble anyone real or famous.',
  'Save it as portrait.png in the current folder. Never draw it with code. If you cannot generate images, change nothing and say why in one short sentence.',
].join(' ')

function newestPicture(dir: string): Buffer | null {
  const files = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name))
  const pictures = files.filter((f) => statSync(f).size <= MOST_BYTES).toSorted((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs).map((f) => readFileSync(f))
  return pictures.find((body) => extensionOf(body) !== null) ?? null
}

/** Copilot works in an empty folder and with settings of its own, so it sees nothing of the user's projects, loads no add-on and leaves no session behind. */
export const drawWithCopilot: Draw = async (prompt, signal) => {
  const root = mkdtempSync(join(tmpdir(), 'ever-tower-portrait-'))
  const [cwd, home] = [join(root, 'work'), join(root, 'home')]
  try {
    for (const dir of [cwd, home]) mkdirSync(dir)
    const args = ['-p', prompt, '--allow-all-tools', '--deny-tool', 'shell', '--deny-tool', 'url', '--no-ask-user', '--no-custom-instructions', '--no-auto-update', '--no-color', '--silent']
    const { error, said } = await new Promise<{ error: Error | null; said: string }>((resolve) => {
      const child = execFile('copilot', args, { cwd, signal, timeout: TIME_LIMIT_MS, env: { ...process.env, COPILOT_HOME: home } }, (error, stdout, stderr) => resolve({ error, said: `${stdout}`.trim() || `${stderr}`.trim() }))
      child.stdin?.end()
    })
    const picture = newestPicture(cwd)
    if (picture) return { picture }
    if (error && 'killed' in error && error.killed) return { problem: 'Copilot took too long.' }
    const reason = withoutSecrets(said).replace(/\s+/g, ' ')
    return { problem: `Copilot’s Free and Student plans can’t create images, and a company can switch them off.${reason ? ` Copilot said: “${reason.length > LONGEST_REASON ? `${reason.slice(0, LONGEST_REASON)}…` : reason}”` : ''}` }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

export function hasProgram(name: string, path = process.env.PATH ?? ''): boolean {
  return path.split(delimiter).filter(Boolean).some((dir) => {
    try {
      accessSync(join(dir, name), constants.X_OK)
      return true
    } catch {
      return false
    }
  })
}

interface Deps { photosDir: string; /** Whether someone has or had this photo. */ isUsed: (photo: string) => boolean; draw?: Draw; canDraw?: () => boolean }

/** Creates photos of invented people, only when the user asks for it. */
export function createPortraitMaker({ photosDir, isUsed, draw = drawWithCopilot, canDraw = () => hasProgram('copilot') }: Deps) {
  let making: { done: number; total: number } | null = null
  let problem: string | null = null
  const stopped = new AbortController()

  /** Newest first. */
  const unused = (): string[] => readdirSync(photosDir)
    .map((name) => ({ name, photo: `/photos/${name}` })).filter(({ photo }) => createdIsMan(photo) !== null && !isUsed(photo))
    .map((p) => ({ ...p, at: statSync(join(photosDir, p.name)).mtimeMs })).toSorted((a, b) => b.at - a.at || a.name.localeCompare(b.name)).map((p) => p.photo)
  const make = async (isMan: boolean): Promise<string | null> => {
    const drawn = await draw(promptFor(isMan), stopped.signal).catch((e: Error) => ({ problem: e.message }))
    if (stopped.signal.aborted) return 'EverTower was stopped.'
    if ('problem' in drawn) return drawn.problem
    const extension = extensionOf(drawn.picture)
    if (!extension) return 'That was no picture.'
    // As it came: it carries a mark that says an AI made it.
    writeFileSync(join(photosDir, `${isMan ? 'man' : 'woman'}-${randomUUID()}.${extension}`), drawn.picture, { mode: 0o600 })
    making = { done: (making?.done ?? 0) + 1, total: ORDER.length }
    return null
  }
  const makeAll = async (): Promise<void> => {
    // One alone first: when it isn't possible, that is all it costs.
    const first = await make(ORDER[0]!)
    if (first) { problem = first; return }
    const others: (string | null)[] = []
    for (const isMan of ORDER.slice(1)) {
      if (!stopped.signal.aborted) others.push(await make(isMan))
    }
    const reason = others.find((p) => p !== null)
    if (reason) problem = `Only ${making?.done ?? 1} of ${ORDER.length} could be created. ${reason}`
    for (const photo of unused().slice(MOST_UNUSED)) rmSync(join(photosDir, photo.slice('/photos/'.length)), { force: true })
  }
  return {
    state: (): PortraitState => ({ photos: unused(), canCreate: canDraw(), making, problem }),
    /** False when it can't start, or runs already. */
    start(): boolean {
      if (making || stopped.signal.aborted || !canDraw()) return false
      making = { done: 0, total: ORDER.length }
      problem = null
      void makeAll().catch((e: Error) => { problem = e.message }).finally(() => { making = null })
      return true
    },
    stop: (): void => stopped.abort(),
  }
}
