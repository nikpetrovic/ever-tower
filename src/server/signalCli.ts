import { execFile, spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'
import { z } from 'zod'
import type { SignalState } from '../shared/types.ts'

const LIST_TIMEOUT_MS = 30_000
const CALL_TIMEOUT_MS = 60_000
const STOP_TIMEOUT_MS = 3000

/** Only what EverTower uses of a message. Everything else in it is ignored. */
const data = z.object({
  timestamp: z.number(), message: z.string().nullish(), viewOnce: z.boolean().nullish(), groupInfo: z.unknown().optional(), storyContext: z.unknown().optional(),
  quote: z.object({ id: z.number() }).nullish(), attachments: z.array(z.object({ contentType: z.string().nullish() })).nullish(),
})
const received = z.object({
  envelope: z.object({ sourceUuid: z.string().nullish(), dataMessage: data.nullish(), editMessage: z.object({ dataMessage: data }).nullish() }),
  exception: z.object({ type: z.string() }).nullish(),
})
export type Received = z.infer<typeof received>
const answer = z.object({ id: z.string(), result: z.unknown().optional(), error: z.object({ message: z.string() }).nullish() })
const note = z.object({ method: z.literal('receive'), params: z.unknown() })

/** Signal CLI didn't do what it was asked for. When it is `unknown`, it may have done it all the same. */
export class SignalError extends Error {
  readonly unknown: boolean
  readonly missing: SignalState['missing']
  constructor(message: string, unknown = false, missing?: SignalState['missing']) {
    super(message)
    this.unknown = unknown
    this.missing = missing
  }
}

export interface SignalEvents { onMessage: (message: Received) => void; /** It ended by itself. */ onEnd: () => void; /** Another program has this account open. */ onBusy: () => void }
export interface SignalCli {
  accounts: () => Promise<string[]>
  start: (account: string, events: SignalEvents) => void
  call: (method: string, params?: object) => Promise<unknown>
  stop: () => Promise<void>
}

/** Talks to Signal CLI over its input and output, so no port is opened. */
export function createSignalCli(program = 'signal-cli'): SignalCli {
  let child: ChildProcess | null = null
  let next = 0
  const waiting = new Map<string, { done: (value: unknown) => void; fail: (error: Error) => void; timer: NodeJS.Timeout }>()
  const settle = (id: string) => {
    const call = waiting.get(id)
    clearTimeout(call?.timer)
    waiting.delete(id)
    return call
  }
  const failAll = () => { for (const id of [...waiting.keys()]) settle(id)?.fail(new SignalError('Signal CLI has stopped.', true)) }

  const read = (line: string, { onMessage }: SignalEvents) => {
    let value: unknown
    try {
      value = JSON.parse(line)
    } catch {
      // It writes some notes for people there too.
      return
    }
    const reply = answer.safeParse(value)
    if (reply.success) {
      const { id, result, error } = reply.data
      const call = settle(id)
      return error ? call?.fail(new SignalError(error.message)) : call?.done(result)
    }
    const message = received.safeParse(note.safeParse(value).data?.params)
    if (message.success) onMessage(message.data)
  }

  return {
    async accounts() {
      const { stdout } = await promisify(execFile)(program, ['-o', 'json', 'listAccounts'], { timeout: LIST_TIMEOUT_MS }).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') throw new SignalError('Signal CLI is not installed. The installation guide says how to install it.', false, 'program')
        throw new SignalError('Signal CLI couldn’t list its accounts. Run “signal-cli listAccounts” in a terminal to see why.')
      })
      return z.array(z.object({ number: z.string().nullish() })).parse(JSON.parse(stdout)).flatMap((a) => a.number ?? [])
    },
    start(account, events) {
      const own = spawn(program, ['-a', account, 'jsonRpc', '--ignore-attachments', '--ignore-stories'], { stdio: ['pipe', 'pipe', 'pipe'] })
      child = own
      const end = () => {
        if (child !== own) return
        child = null
        failAll()
        events.onEnd()
      }
      own.once('error', end).once('exit', end)
      // Writing to a program that has just ended isn't a reason to stop EverTower.
      own.stdin.on('error', () => {})
      createInterface({ input: own.stdout }).on('line', (line) => { if (child === own) read(line, events) })
      // Its log may contain numbers, so it is never shown.
      createInterface({ input: own.stderr }).on('line', (line) => { if (child === own && line.includes('in use by another instance')) events.onBusy() })
    },
    call: (method, params = {}) => new Promise((done, fail) => {
      if (!child?.stdin?.writable) return fail(new SignalError('Signal CLI isn’t running.'))
      const id = String(++next)
      const timer = setTimeout(() => settle(id)?.fail(new SignalError('Signal CLI didn’t answer in time.', true)), CALL_TIMEOUT_MS)
      waiting.set(id, { done, fail, timer })
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
    }),
    stop: () => new Promise((done) => {
      const own = child
      child = null
      failAll()
      if (!own || own.exitCode !== null || own.signalCode !== null) return done()
      const force = setTimeout(() => own.kill('SIGKILL'), STOP_TIMEOUT_MS)
      own.once('exit', () => { clearTimeout(force); done() })
      own.kill('SIGTERM')
    }),
  }
}
