import { describe, expect, it } from 'vitest'
import { combineStatus, parseAgents } from '../../src/server/status.ts'

const status = (agent: object) => parseAgents(JSON.stringify([{ sessionId: 's', name: 'n', ...agent }]))[0]?.status

describe('parseAgents', () => {
  it('maps what Claude Code reports', () => {
    expect(status({ pid: 1, status: 'busy' })).toBe('working')
    expect(status({ pid: 1, status: 'busy', state: 'working' })).toBe('working')
    expect(status({ pid: 1, status: 'idle' })).toBe('idle')
    expect(status({ pid: 1, status: 'waiting' })).toBe('waiting')
    expect(status({ pid: 1, status: 'something new' })).toBe('idle')
    expect(status({ pid: 1, status: 'idle', state: 'blocked' })).toBe('standby')
    expect(status({ pid: 1, status: 'waiting', state: 'blocked' })).toBe('waiting')
    expect(status({ pid: 1, status: 'busy', state: 'blocked' })).toBe('working')
    expect(status({ status: 'busy' })).toBe('offline')
  })
  it('counts a session as open exactly while its process is running', () => {
    expect(status({ state: 'blocked' })).toBe('offline')
    expect(status({ pid: null, status: null, state: 'blocked' })).toBe('offline')
    expect(status({ state: 'done' })).toBe('offline')
    // It has finished its task, but still gets messages.
    expect(status({ pid: 1, status: 'idle', state: 'done' })).toBe('idle')
  })
  it('knows the ID that opens a background session', () => {
    const [own, background] = parseAgents(JSON.stringify([{ sessionId: 's1', name: 'a', pid: 1, kind: 'interactive' }, { sessionId: 's2', name: 'b', pid: 2, kind: 'background', id: '1a2b3c4d' }]))
    expect([own?.attachId, background?.attachId]).toEqual([null, '1a2b3c4d'])
    expect(parseAgents(JSON.stringify([{ sessionId: 's', name: 'n', pid: 1, kind: 'background', id: 'x; rm -rf' }]))[0]?.attachId).toBeNull()
  })
  it('refuses output it does not understand', () => {
    expect(() => parseAgents('nope')).toThrow()
    expect(() => parseAgents('{"a":1}')).toThrow(/list/)
  })
  it('skips entries without a session', () => {
    expect(parseAgents('[{"pid":1},null]')).toEqual([])
  })
})

describe('combineStatus', () => {
  it('shows the most important status', () => {
    expect(combineStatus(['idle', 'working'])).toBe('working')
    expect(combineStatus(['working', 'waiting'])).toBe('waiting')
    expect(combineStatus(['idle', 'standby'])).toBe('standby')
    expect(combineStatus(['standby', 'working'])).toBe('working')
    expect(combineStatus(['offline', 'idle'])).toBe('idle')
    expect(combineStatus([])).toBe('offline')
  })
})
