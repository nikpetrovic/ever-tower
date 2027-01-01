import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, expect, it, vi } from 'vitest'
import { createCloser } from '../../src/server/closer.ts'

const NOW = Date.parse('2027-01-01T12:00:00.000Z')
let agents: object[], processes: { pid: number; ppid: number; command: string }[], dir: string
const kill = vi.fn((pid: number) => { processes = processes.filter((p) => p.pid !== pid) })
const stop = vi.fn(async (_id: string): Promise<{ reason: string; ways: [] } | null> => null)
const agent = (sessionId: string, pid: number, o: object = {}) => ({ sessionId, name: sessionId, kind: 'interactive', pid, status: 'idle', cwd: '/news', ...o })
const closer = () => createCloser({ claudeDir: dir, listAgents: async () => JSON.stringify(agents), processes: async () => processes, kill, stop, now: () => NOW, everyMs: 1, limitMs: 20 })
const wrote = (path: string, minutesAgo: number) => {
  const file = join(dir, 'projects/-news', path)
  mkdirSync(join(file, '..'), { recursive: true })
  writeFileSync(file, '{}\n')
  utimesSync(file, (NOW - minutesAgo * 60_000) / 1000, (NOW - minutesAgo * 60_000) / 1000)
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'tower-'))
  agents = [agent('a', 11), agent('b', 12)]
  processes = [{ pid: 11, ppid: 1, command: 'claude' }, { pid: 12, ppid: 1, command: '/opt/bin/claude --resume b' }, { pid: 13, ppid: 12, command: 'npm exec some-server' }]
  kill.mockClear()
  stop.mockClear()
})

it('ends only the process of this session', async () => {
  expect(await closer().close('b')).toBeNull()
  expect(kill.mock.calls).toEqual([[12]])
})
it('knows when each one was last active, also through its helpers', async () => {
  wrote('a.jsonl', 50)
  wrote('b.jsonl', 30)
  wrote('b/subagents/agent-1.jsonl', 10)
  const seen = await closer().look()
  expect(seen.get('a')).toMatchObject({ lastActive: '2027-01-01T11:10:00.000Z', blocked: null, cwd: '/news' })
  expect(seen.get('b')).toMatchObject({ lastActive: '2027-01-01T11:50:00.000Z', blocked: null })
})
it.each([
  ['is working', () => { agents = [agent('b', 12, { status: 'busy' })] }, /is working/],
  ['waits in its console', () => { agents = [agent('b', 12, { status: 'waiting' })] }, /waits for you in its console/],
  ['runs a command', () => { processes = [...processes, { pid: 14, ppid: 12, command: '/bin/zsh -c source /x/.claude/shell-snapshots/snapshot-zsh-1.sh && npm test' }] }, /command is still running/],
  ['has a helper at work', () => wrote('b/subagents/agent-1.jsonl', 1), /helper was active/],
  ['is another program by now', () => { processes = [{ pid: 12, ppid: 1, command: '/Applications/Game.app/Game' }] }, /can’t tell which program/],
])('never closes one that %s', async (_, prepare, reason) => {
  prepare()
  const c = closer()
  expect((await c.look()).get('b')?.blocked).toMatch(reason)
  expect(await c.close('b')).toMatch(reason)
  expect(kill).not.toHaveBeenCalled()
})
it('has nothing to do when it is closed already', async () => {
  agents = [agent('a', 11), agent('b', 12, { pid: undefined })]
  expect(await closer().close('b')).toBeNull()
  expect(kill).not.toHaveBeenCalled()
})
it('leaves those in the background to Claude Code', async () => {
  agents = [agent('b', 12, { kind: 'background', id: 'ab12' })]
  expect(await closer().close('b')).toBeNull()
  expect([stop.mock.calls, kill.mock.calls]).toEqual([[['b']], []])
  stop.mockResolvedValueOnce({ reason: 'No.', ways: [] })
  expect(await closer().close('b')).toBe('No.')
})
it('says so when it doesn’t end, or can’t be ended', async () => {
  kill.mockImplementationOnce(() => {})
  expect(await closer().close('b')).toMatch(/didn’t end in time/)
  kill.mockImplementationOnce(() => { throw new Error('EPERM') })
  expect(await closer().close('b')).toMatch(/EPERM/)
})
