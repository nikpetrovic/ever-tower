import { describe, expect, it } from 'vitest'
import { parsePiLines, piFolderName, sessionIdOf } from '../../src/server/pi.ts'
import * as pi from '../piFixtures.ts'

const parse = (...lines: string[]) => parsePiLines(lines, 'p1', 'max')

describe('pi session files', () => {
  it('are found by folder and file name', () => {
    expect(piFolderName('/Users/me/my.app')).toBe('--Users-me-my.app--')
    expect(sessionIdOf('/a/2026-01-02T10-00-00-000Z_01a2-b3.jsonl')).toBe('01a2-b3')
    expect(sessionIdOf('/a/notes.jsonl')).toBeNull()
  })
  it('tell the folder and the last text of a turn', () => {
    expect(parse(pi.header(), pi.answer('Reading', { stop: 'toolUse' }), pi.answer('Done.', { id: 'e1' }))).toEqual({
      problems: 0,
      events: [
        { type: 'session', sessionId: 'p1', cwd: '/x', agent: 'pi' },
        { type: 'closing', sessionId: 'p1', recordId: 'p1:e1', at: '2026-01-02T10:00:00.000Z', text: 'Done.' },
      ],
    })
  })
  it('tell what the user wrote', () => {
    expect(parse(pi.prompt('Hi')).events).toEqual([{ type: 'piPrompt', sessionId: 'p1', recordId: expect.stringMatching(/^p1:/), personId: 'max', at: '2026-01-02T10:00:00.000Z', text: 'Hi' }])
  })
  it('leave out what a fork has copied from its parent', () => {
    const copied = pi.answer('Old', { at: '2026-01-01T10:00:00.000Z' })
    expect(parse(pi.header('p1', { parentSession: '/a.jsonl' }), copied, pi.answer('New', { at: '2026-01-02T11:00:00.000Z' })).events.filter((e) => e.type === 'closing')).toMatchObject([{ text: 'New' }])
  })
  it('count broken lines and skip unknown ones', () => {
    expect(parse('{broken', '{"type":"new_thing"}', '', '{"type":"message","id":"a","timestamp":"no","message":{"role":"user","content":"Hi"}}')).toEqual({ events: [], problems: 2 })
  })
})
