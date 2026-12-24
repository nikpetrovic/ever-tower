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
    expect(status({ state: 'blocked' })).toBe('waiting')
    expect(status({ state: 'done' })).toBe('offline')
    expect(status({ pid: 1, status: 'idle', state: 'done' })).toBe('offline')
    expect(status({ status: 'busy' })).toBe('offline')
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
    expect(combineStatus(['offline', 'idle'])).toBe('idle')
    expect(combineStatus([])).toBe('offline')
  })
})
