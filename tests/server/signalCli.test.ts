import { appendFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSignalCli } from '../../src/server/signalCli.ts'
import type { Received, SignalCli } from '../../src/server/signalCli.ts'

let dir: string, cli: SignalCli
const events = () => ({ onMessage: vi.fn<(m: Received) => void>(), onEnd: vi.fn(), onBusy: vi.fn() })
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'signal-'))
  vi.stubEnv('FAKE_SIGNAL_DIR', dir)
  cli = createSignalCli(join(import.meta.dirname, '../e2e/fakeSignal.mjs'))
})
afterEach(async () => { await cli.stop(); vi.unstubAllEnvs() })

describe('Signal CLI', () => {
  it('lists its accounts, and says what to do when it can’t', async () => {
    expect(await cli.accounts()).toEqual(['+10000000000'])
    writeFileSync(join(dir, 'no-list'), '')
    await expect(cli.accounts()).rejects.toThrow('signal-cli listAccounts')
    await expect(createSignalCli(join(dir, 'missing')).accounts()).rejects.toMatchObject({ missing: 'program', message: expect.stringContaining('not installed') })
  })
  it('sends, receives and stops without calling that an accident', async () => {
    const on = events()
    cli.start('+10000000000', on)
    expect(await cli.call('send', { recipient: ['me'], message: 'Hi' })).toMatchObject({ timestamp: expect.any(Number) })
    expect(JSON.parse(readFileSync(join(dir, 'args.jsonl'), 'utf8'))).toEqual(['-a', '+10000000000', 'jsonRpc', '--ignore-attachments', '--ignore-stories'])
    appendFileSync(join(dir, 'in.jsonl'), `${JSON.stringify({ envelope: { sourceUuid: 'u', sourceNumber: '+1', dataMessage: { timestamp: 5, message: 'Yo', quote: { id: 3, text: 'x' } } } })}\n{"envelope":7}\n`)
    await vi.waitFor(() => expect(on.onMessage).toHaveBeenCalledTimes(1))
    expect(on.onMessage.mock.calls[0]![0].envelope).toEqual({ sourceUuid: 'u', dataMessage: { timestamp: 5, message: 'Yo', quote: { id: 3 } } })
    await cli.stop()
    expect(on.onEnd).not.toHaveBeenCalled()
    await expect(cli.call('version')).rejects.toThrow('isn’t running')
  })
  it('passes on a refusal', async () => {
    writeFileSync(join(dir, 'fail'), 'Failed to send message')
    cli.start('+1', events())
    await expect(cli.call('send')).rejects.toMatchObject({ message: 'Failed to send message', unknown: false })
  })
  it('says when it ended by itself, and that an open request may have been carried out', async () => {
    const on = events()
    writeFileSync(join(dir, 'silent'), '')
    cli.start('+1', on)
    const call = expect(cli.call('send')).rejects.toMatchObject({ unknown: true })
    writeFileSync(join(dir, 'die'), '')
    await call
    expect(on.onEnd).toHaveBeenCalledTimes(1)
  })
  it('notices another program with the same account, and a missing program', async () => {
    const on = events()
    writeFileSync(join(dir, 'busy'), '')
    cli.start('+1', on)
    await vi.waitFor(() => expect(on.onBusy).toHaveBeenCalled())
    await cli.stop()
    const missing = createSignalCli(join(dir, 'missing'))
    missing.start('+1', on)
    await vi.waitFor(() => expect(on.onEnd).toHaveBeenCalledTimes(1))
  })
})
