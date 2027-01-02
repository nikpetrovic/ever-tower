import { createAdviser, hasProgram, thinkQuietly } from './advice.ts'
import { createImportFolder } from './importFolder.ts'
import { createBriefing } from './briefing.ts'
import { createReplacements } from './replacements.ts'
import { createCatchUp } from './catchUp.ts'
import { createWorkflows } from './workflows.ts'
import { execFile } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { createCollector } from './collector.ts'
import { loadSettings, SETTINGS_FILE } from './config.ts'
import { createCloser } from './closer.ts'
import { createEmployer } from './employ.ts'
import { createCourier, runClaude } from './courier.ts'
import { buildServer } from './http.ts'
import { createOutbox } from './outbox.ts'
import { createClaudeMail } from './claudeMail.ts'
import { createMeetings, saidIn } from './meeting.ts'
import { createPost } from './post.ts'
import { createQueue } from './queue.ts'
import { createResults } from './results.ts'
import { createPiLink } from './piLink.ts'
import type { AddOnSession } from './piLink.ts'
import type { Post } from './post.ts'
import type { Tool } from '../shared/tools.ts'
import { createPlaces, RESTART_CODE, useFolders } from './places.ts'
import { checkPort, HOST, startProblem } from './port.ts'
import { openStore } from './store.ts'
import { createSignal } from './signal.ts'
import { createSignalCli } from './signalCli.ts'
import { createPiModels, createSuggester, runQuietly } from './suggest.ts'
import { createWaker, runInFolder, startInFolder } from './wake.ts'

const AGENTS_TIMEOUT_MS = 4000

const listAgents = async () =>
  (await promisify(execFile)('claude', ['agents', '--json', '--all'], { timeout: AGENTS_TIMEOUT_MS, maxBuffer: 10 * 1024 * 1024 })).stdout

async function main(): Promise<void> {
  const file = process.argv[2]
  const config = loadSettings(file)
  useFolders(config)
  await checkPort(config.port)
  const store = openStore(join(config.dataDir, 'tower.db'), config)
  const pi = config.pi && createPiLink(config.pi.linkDir)
  const copilot = config.copilot && createPiLink(config.copilot.linkDir, undefined, 'copilot')
  const claude = config.claudeLinkDir ? createPiLink(config.claudeLinkDir, undefined, 'claude') : undefined
  /** Whoever looks at the open sessions also takes along what their agents want to send. */
  const withLetters = <T extends AddOnSession>(tool: Tool, list: () => Promise<T[]>) => async (): Promise<T[]> => {
    const sessions = await list()
    post.take(tool, sessions)
    return sessions
  }
  const claudeMail = claude && createClaudeMail({ link: claude, listAgents, take: (sessions) => post.take('claude', sessions) })
  const collector = createCollector({ config, store, listAgents: claudeMail?.look ?? listAgents, listPi: pi && withLetters('pi', pi.list), setPiRole: pi?.setRole, setPiHelpers: pi?.setHelpers, setPiGuard: pi?.setGuard, listCopilot: copilot && withLetters('copilot', copilot.list) })
  const waker = createWaker({ run: runInFolder(), listAgents })
  const wake = async (sessionId: string) => waker({ sessionId, cwd: collector.folderOf(sessionId) ?? '', onlyListed: store.isOfCandidate(sessionId), addDirs: collector.foldersOf(sessionId) })
  const employer = createEmployer({ start: startInFolder(), listAgents })
  const closer = createCloser({ claudeDir: config.claudeDir, listAgents, stop: employer.stop })
  const workflows = createWorkflows({ store, helperFor: collector.helperFor, reportsDir: resolve(config.dataDir, 'audits') })
  const resultsDir = resolve(config.dataDir, 'team')
  const outbox = createOutbox({ store, saidIn: (chat, person, onlyYours) => saidIn({ store, items: collector.items }, chat, person, onlyYours), personOf: collector.personForSession, workflows, reportsDir: resolve(config.dataDir, 'audits'), resultsDir, courier: createCourier(runClaude(config.dataDir)), pi, copilot, states: collector.states, wake, isBusy: (personId) => employer.busy.has(personId), onChange: collector.outgoingChanged, cantWrite: (id) => post.problemOf(id) !== null, hasPhone: () => signal.hasPhone() })
  const post: Post = createPost({ store, personOf: collector.personForSession, states: collector.states, links: { ...(claudeMail && { claude: { answer: claudeMail.reply } }), ...(pi && { pi }), ...(copilot && { copilot }) }, pass: outbox.passOn, onChange: collector.outgoingChanged })
  const catchUp = createCatchUp({ store, items: collector.items, states: collector.states, outbox })
  const briefing = createBriefing({ store, items: collector.items, states: collector.states, send: outbox.send, canWrite: (id) => !store.isMailPaused() && post.problemOf(id) === null })
  const meetings = createMeetings({ store, items: collector.items, states: collector.states, send: outbox.send, onLetter: post.look })
  const replacements = createReplacements({ store, items: collector.items, states: collector.states, send: outbox.send, canWrite: (id) => !store.isMailPaused() && post.problemOf(id) === null, sessionsOf: collector.sessionsOf, onChange: () => { collector.peopleChanged(); void collector.refreshStates().catch((error) => console.error(error)) } })
  const queue = createQueue({ store, items: collector.items, states: collector.states, send: outbox.send, personOf: collector.personForSession, reportsDir: resolve(config.dataDir, 'research') })
  collector.onSteps(queue.changed)
  collector.subscribe((event) => { if (event.type === 'items') queue.look(event.items); else if (event.type === 'states') queue.look() })
  // A message can wait for someone to be open again, also where no agent can write messages itself.
  collector.subscribe((event) => { if (event.type === 'states') post.look() })
  const results = createResults({ store, dir: resultsDir, items: collector.items, onChange: collector.outgoingChanged })
  collector.subscribe((event) => { if (event.type === 'items') results.look(event.items); else if (event.type === 'states') results.look([]) })
  const suggester = createSuggester({ ask: runQuietly(), piModelOf: config.pi ? createPiModels(config.pi.dir) : () => null })
  const signal = createSignal({ cli: createSignalCli(), store, items: collector.items, states: collector.states, send: outbox.send })
  collector.subscribe((event) => { if (event.type === 'items') signal.itemsChanged(event.items) })
  const places = createPlaces({ config, claude: collector.claude, isReached: collector.isReached })
  /** Only `npm start` and `npm run dev` start the server again. */
  const restart = process.env.EVER_TOWER_RESTARTS ? () => void stop(RESTART_CODE) : null
  const photosDir = join(config.dataDir, 'photos')
  mkdirSync(photosDir, { recursive: true, mode: 0o700 })
  const adviser = createAdviser({ think: thinkQuietly, isThere: (tool) => (tool === 'claude' || config[tool] !== undefined) && hasProgram(tool) })
  const imports = createImportFolder({ dir: config.workflowsDir ?? resolve(config.dataDir, 'workflows'), store, ai: adviser.ai })
  const app = buildServer({ config, store, collector, outbox, workflows, queue, imports, adviser, employer, closer, wake, suggester, signal, places, post, briefing, meetings, replacements, settings: { file: file ? resolve(file) : SETTINGS_FILE, restart } })
  await app.listen({ host: HOST, port: config.port })
  await collector.start()
  catchUp.findOlder()
  results.look(collector.items())
  collector.subscribe((event) => { if (event.type === 'items' || event.type === 'states') { catchUp.look(); briefing.look(); meetings.look(); replacements.look() } })
  // Waiting for an answer also ends when nothing else happens.
  setInterval(() => { briefing.look(); meetings.look(); replacements.look() }, 30_000).unref()
  places.start()
  imports.start()
  // What the phone has sent in the meantime needs to know who is running.
  void collector.refreshStates().catch((error) => console.error(error)).finally(signal.start)
  console.log(`ever-tower is running at ${process.env.EVER_TOWER_PAGE ?? `http://localhost:${config.port}`} (stop with Ctrl+C)`)

  let isStopping = false
  async function stop(code: number): Promise<void> {
    if (isStopping) return
    isStopping = true
    collector.stop()
    places.stop()
    imports.stop()
    await signal.stop()
    await app.close()
    store.close()
    process.exit(code)
  }
  process.on('SIGINT', () => void stop(0))
  process.on('SIGTERM', () => void stop(0))
}

main().catch((error: NodeJS.ErrnoException) => {
  console.error(startProblem(error))
  process.exit(1)
})
