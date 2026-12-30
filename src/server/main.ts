import { execFile } from 'node:child_process'
import { connect, createServer } from 'node:net'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { createCollector } from './collector.ts'
import { DEFAULTS, loadConfig } from './config.ts'
import { createEmployer } from './employ.ts'
import { createCourier, runClaude } from './courier.ts'
import { buildServer } from './http.ts'
import { createOutbox } from './outbox.ts'
import { createPiLink } from './piLink.ts'
import { openStore } from './store.ts'
import { createSignal } from './signal.ts'
import { createSignalCli } from './signalCli.ts'
import { createPiModels, createSuggester, runQuietly } from './suggest.ts'
import { createWaker, runInFolder, startInFolder } from './wake.ts'

const HOST = '127.0.0.1'
const AGENTS_TIMEOUT_MS = 4000
const CONNECT_TIMEOUT_MS = 1000

const listAgents = async () =>
  (await promisify(execFile)('claude', ['agents', '--json', '--all'], { timeout: AGENTS_TIMEOUT_MS, maxBuffer: 10 * 1024 * 1024 })).stdout

const answers = (host: string, port: number): Promise<boolean> => new Promise((done) => {
  const socket = connect({ host, port, timeout: CONNECT_TIMEOUT_MS })
  const finish = (answer: boolean) => { socket.destroy(); done(answer) }
  socket.once('connect', () => finish(true)).once('error', () => finish(false)).once('timeout', () => finish(false))
})

/** Fails when the port is taken, before anything else is touched. */
async function checkPort(port: number): Promise<void> {
  // A program on all addresses doesn't stop us from listening on ours, but the browser could reach it instead.
  if ((await Promise.all(['127.0.0.1', '::1'].map((host) => answers(host, port)))).includes(true)) {
    throw Object.assign(new Error('Port in use'), { code: 'EADDRINUSE', port })
  }
  return new Promise((done, fail) => {
    const probe = createServer().once('error', fail).listen(port, HOST, () => probe.close(() => done()))
  })
}

async function main(): Promise<void> {
  const file = process.argv[2]
  const config = file ? loadConfig(resolve(file)) : loadConfig(join(import.meta.dirname, '../../ever-tower.config.json'), DEFAULTS)
  await checkPort(config.port)
  const store = openStore(join(config.dataDir, 'tower.db'), config)
  const pi = config.pi && createPiLink(config.pi.linkDir)
  const copilot = config.copilot && createPiLink(config.copilot.linkDir, undefined, 'copilot')
  const collector = createCollector({ config, store, listAgents, listPi: pi?.list, setPiRole: pi?.setRole, listCopilot: copilot?.list })
  const waker = createWaker({ run: runInFolder(), listAgents })
  const wake = async (sessionId: string) => waker({ sessionId, cwd: collector.folderOf(sessionId) ?? '', onlyListed: store.isOfCandidate(sessionId) })
  const employer = createEmployer({ start: startInFolder(), listAgents })
  const outbox = createOutbox({ store, courier: createCourier(runClaude(config.dataDir)), pi, copilot, states: collector.states, wake, isBusy: (personId) => employer.busy.has(personId), onChange: collector.outgoingChanged })
  const suggester = createSuggester({ ask: runQuietly(), piModelOf: config.pi ? createPiModels(config.pi.dir) : () => null })
  const signal = createSignal({ cli: createSignalCli(), store, items: collector.items, states: collector.states, send: outbox.send })
  collector.subscribe((event) => { if (event.type === 'items') signal.itemsChanged(event.items) })
  const app = buildServer({ config, store, collector, outbox, employer, suggester, signal })
  await app.listen({ host: HOST, port: config.port })
  await collector.start()
  // What the phone has sent in the meantime needs to know who is running.
  void collector.refreshStates().catch((error) => console.error(error)).finally(signal.start)
  console.log(`ever-tower is running at http://localhost:${config.port} (stop with Ctrl+C)`)

  const stop = async () => {
    collector.stop()
    await signal.stop()
    await app.close()
    store.close()
    process.exit(0)
  }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
}

main().catch((error: NodeJS.ErrnoException) => {
  const message = error.code === 'EADDRINUSE'
    ? `Port ${(error as { port?: number }).port} is already in use. Is ever-tower already running? Otherwise put another one into ever-tower.config.json, such as { "port": 4400 }.`
    : `ever-tower could not start: ${error.message}`
  console.error(message)
  process.exit(1)
})
