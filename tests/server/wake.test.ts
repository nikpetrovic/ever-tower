import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { createWaker } from '../../src/server/wake.ts'

const SLEEPER = '11111111-2222-4333-8444-555555555555'
const cwd = mkdtempSync(join(tmpdir(), 'wake-'))
const closed = { sessionId: SLEEPER, name: 'Fix login', cwd, kind: 'background', id: 'ab12cd34', state: 'done' }
const open = { ...closed, pid: 7, status: 'idle' }
/** Each look at the list gives the next one; the last one stays. */
const setup = (lists: object[][], run = vi.fn(async (_args: string[], _cwd: string) => null as string | null)) => {
  let look = 0
  const listAgents = async () => JSON.stringify(lists[Math.min(look++, lists.length - 1)])
  return { run, wake: createWaker({ run, listAgents, everyMs: 1, limitMs: 40 }) }
}

describe('waking', () => {
  it('restarts a session of the background list, and waits until it is open', async () => {
    const { run, wake } = setup([[closed], [closed], [open]])
    expect(await wake({ sessionId: SLEEPER, cwd })).toEqual({ ok: true, name: 'Fix login' })
    expect(run.mock.calls).toEqual([[['respawn', 'ab12cd34'], cwd]])
  })
  it('names the other folders again, because Claude Code forgets them', async () => {
    const { run, wake } = setup([[], [open]])
    await wake({ sessionId: SLEEPER, cwd, addDirs: ['/x/shop', '/x/news'] })
    expect(run.mock.calls).toEqual([[['--add-dir', '/x/shop', '/x/news', '--bg', '--resume', SLEEPER], cwd]])
  })
  it('continues a session that was closed in a terminal in the background', async () => {
    const { run, wake } = setup([[], [{ ...open, name: 'New name' }]])
    expect(await wake({ sessionId: SLEEPER, cwd })).toEqual({ ok: true, name: 'New name' })
    expect(run.mock.calls).toEqual([[['--bg', '--resume', SLEEPER], cwd]])
  })
  it('starts nothing when the session is open already, or is just being woken', async () => {
    const already = setup([[open]])
    expect(await already.wake({ sessionId: SLEEPER, cwd })).toMatchObject({ ok: true })
    expect(already.run).not.toHaveBeenCalled()
    const { run, wake } = setup([[closed], [open]])
    await Promise.all([wake({ sessionId: SLEEPER, cwd }), wake({ sessionId: SLEEPER, cwd })])
    expect(run).toHaveBeenCalledTimes(1)
  })
  it('says why it did not work', async () => {
    const reason = async (w: ReturnType<typeof setup>['wake'], folder = cwd, sessionId = SLEEPER) => {
      const result = await w({ sessionId, cwd: folder })
      return result.ok ? null : result.reason
    }
    expect(await reason(setup([[closed]]).wake)).toBe('The agent didn’t wake up in time.')
    expect(await reason(setup([[closed]], vi.fn(async () => 'No conversation found')).wake)).toBe('The agent couldn’t be woken: No conversation found')
    const gone = setup([[]])
    expect(await reason(gone.wake, join(cwd, 'gone'))).toBe('The agent couldn’t be woken: its folder no longer exists.')
    expect(await reason(gone.wake, cwd, '--dangerous')).toMatch(/couldn’t be woken/)
    expect(gone.run).not.toHaveBeenCalled()
    expect(await reason(createWaker({ run: vi.fn(), listAgents: async () => { throw new Error('no list') } }))).toBe('The agent couldn’t be woken: no list')
  })
})
