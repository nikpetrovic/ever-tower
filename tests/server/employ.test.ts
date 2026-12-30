import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { createEmployer } from '../../src/server/employ.ts'

const ID = '0a8cddcf-1111-4222-8333-444455556666'
const COPY = '390e0d43-1111-4222-8333-444455556666'
const cwd = mkdtempSync(join(tmpdir(), 'tower-'))
const listed = (sessionId: string, o: object = {}) => ({ sessionId, id: sessionId.slice(0, 8), kind: 'background', cwd, name: 'Clara R News', pid: 1, status: 'idle', ...o })

function setUp(before: object[] = [], answer: (args: string[]) => { problem?: string; output?: string; next?: object[] } = () => ({})) {
  let agents = before
  const start = vi.fn(async (args: string[], _cwd: string) => {
    const { problem = null, output = '', next } = answer(args)
    if (next) agents = next
    return { problem, output }
  })
  return { start, employer: createEmployer({ start, listAgents: async () => JSON.stringify(agents), everyMs: 1, limitMs: 30 }) }
}
const started = (id: string, next: object[]) => ({ output: `backgrounded · ${id.slice(0, 8)} · Clara R News (idle)\n`, next })
const candidate = { name: 'Clara R News', path: cwd, agent: 'researcher', tools: ['Read', 'Grep'] }

describe('starting a candidate', () => {
  it('starts Claude Code with reading tools only, and finds the whole ID', async () => {
    const { start, employer } = setUp([], () => started(ID, [listed(ID)]))
    expect(await employer.meet(candidate)).toEqual({ ok: true, sessionId: ID })
    expect(start).toHaveBeenCalledWith(['--bg', '--name', 'Clara R News', '--agent', 'researcher', '--tools', 'Read,Grep', '--strict-mcp-config'], cwd)
  })
  it('a worker needs no agent', async () => {
    const { start, employer } = setUp([], () => started(ID, [listed(ID)]))
    await employer.meet({ ...candidate, agent: null })
    expect(start.mock.calls[0]![0]).not.toContain('--agent')
  })
  it('says what to do in a folder that isn’t trusted', async () => {
    const { employer } = setUp([], () => ({ problem: 'Workspace not trusted. Run `claude` in /x once.' }))
    const result = await employer.meet(candidate)
    expect(result).toMatchObject({ ok: false, obstacle: { ways: [{ steps: [{ command: `cd '${cwd}' && claude` }, {}] }] } })
  })
  it('names the other folder when that is the one that isn’t trusted', async () => {
    const { employer } = setUp([], () => ({ problem: 'Added folder not trusted: /x/book. Leave out its --add-dir or start `claude` there once.' }))
    const result = await employer.meet({ ...candidate, addDirs: ['/x/book'] })
    expect(result).toMatchObject({ ok: false, obstacle: { ways: [{ steps: [{ command: "cd '/x/book' && claude" }, {}] }] } })
  })
  it('refuses a name that another open session has, or that looks like an option', async () => {
    const { start, employer } = setUp([listed(COPY)])
    expect(await employer.meet(candidate)).toMatchObject({ ok: false })
    expect(await employer.meet({ ...candidate, name: '--dangerously-skip-permissions' })).toMatchObject({ ok: false })
    expect(start).not.toHaveBeenCalled()
  })
  it('fails when no ID was printed or the session never appears', async () => {
    expect(await setUp([], () => ({ output: 'hello' })).employer.meet(candidate)).toMatchObject({ ok: false })
    expect(await setUp([], () => started(ID, [])).employer.meet(candidate)).toMatchObject({ ok: false })
  })
})

describe('employing', () => {
  const work = { sessionId: ID, name: 'Clara R News', path: cwd, agent: 'researcher' }
  const stopThenCopy = (args: string[]) => (args[0] === 'stop' ? { next: [listed(ID, { pid: undefined })] } : started(COPY, [listed(ID, { pid: undefined }), listed(COPY)]))
  it('stops this session and continues it as a copy with the whole role', async () => {
    const { start, employer } = setUp([listed(ID)], stopThenCopy)
    expect(await employer.employ(work)).toEqual({ ok: true, sessionId: COPY })
    expect(start.mock.calls[0]![0]).toEqual(['stop', '0a8cddcf'])
    const args = start.mock.calls[1]![0]
    expect(args.slice(0, 9)).toEqual(['--bg', '--resume', ID, '--name', 'Clara R News', '--agent', 'researcher', '--system-prompt-snapshot', 'off'])
    expect(args[9]).toBe('--')
    expect(args).not.toContain('--tools')
  })
  it('never continues without a real ID', async () => {
    for (const sessionId of ['', '--continue', 'abc']) {
      const { start, employer } = setUp([listed(ID)], stopThenCopy)
      expect(await employer.employ({ ...work, sessionId })).toMatchObject({ ok: false })
      expect(start).not.toHaveBeenCalled()
    }
  })
  it('doesn’t interrupt someone who is working or waiting', async () => {
    for (const status of ['busy', 'waiting']) {
      const { start, employer } = setUp([listed(ID, { status })])
      expect(await employer.employ(work)).toMatchObject({ ok: false })
      expect(start).not.toHaveBeenCalled()
    }
  })
  it('asks to close a session that is open in a terminal', async () => {
    const { start, employer } = setUp([listed(ID, { kind: 'interactive' })])
    expect(await employer.employ(work)).toMatchObject({ ok: false, obstacle: { reason: expect.stringContaining('terminal') } })
    expect(start).not.toHaveBeenCalled()
  })
  it('doesn’t take the old session for the new one', async () => {
    const { employer } = setUp([listed(ID)], (args) => (args[0] === 'stop' ? { next: [listed(ID, { pid: undefined })] } : started(ID, [listed(ID)])))
    expect(await employer.employ(work)).toMatchObject({ ok: false })
  })
  it('fails when the session doesn’t stop', async () => {
    const { start, employer } = setUp([listed(ID)], () => ({}))
    expect(await employer.employ(work)).toMatchObject({ ok: false })
    expect(start).toHaveBeenCalledTimes(1)
  })
})
