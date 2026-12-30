import { spawn } from 'node:child_process'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { loadSettings } from '../src/server/config.ts'
import { RESTART_CODE } from '../src/server/places.ts'
import { checkPort, startProblem } from '../src/server/port.ts'

const ROOT = resolve(import.meta.dirname, '..')
const PAGE = join(ROOT, 'dist/index.html')
const SOURCES = ['src/web', 'src/shared', 'vite.config.ts', 'package-lock.json'].map((p) => join(ROOT, p))

function newestIn(path: string): number {
  const info = statSync(path, { throwIfNoEntry: false })
  if (!info) return 0
  return info.isDirectory() ? Math.max(info.mtimeMs, ...readdirSync(path).map((f) => newestIn(join(path, f)))) : info.mtimeMs
}
/** Whether the page is missing, or older than what it is made of. */
export const needsBuild = (page = PAGE, sources = SOURCES): boolean => !existsSync(page) || sources.some((s) => newestIn(s) > statSync(page).mtimeMs)

/** The port of the settings, once it is sure that EverTower can use it. Ends with an explanation otherwise. */
export async function freePort(): Promise<number> {
  try {
    const { port } = loadSettings(process.argv[2])
    await checkPort(port)
    return port
  } catch (error) {
    console.error(startProblem(error as NodeJS.ErrnoException))
    process.exit(1)
  }
}

/** Runs the server until it ends, and again when the page has asked for that. */
export function serve(env: NodeJS.ProcessEnv = {}): void {
  const start = () => {
    const server = spawn(process.execPath, [join(ROOT, 'src/server/main.ts'), ...process.argv.slice(2)], { stdio: 'inherit', env: { ...process.env, ...env, EVER_TOWER_RESTARTS: '1' } })
    // The server ends first, after it has saved everything. Ctrl+C reaches it twice, which does no harm.
    const pass = () => { server.kill('SIGTERM') }
    process.on('SIGTERM', pass).on('SIGINT', pass)
    server.once('error', (error) => { console.error(startProblem(error)); process.exit(1) })
    server.once('exit', (code) => {
      process.off('SIGTERM', pass).off('SIGINT', pass)
      if (code === RESTART_CODE) start()
      else process.exit(code ?? 1)
    })
  }
  start()
}
