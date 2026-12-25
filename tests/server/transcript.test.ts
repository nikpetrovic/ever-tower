import { describe, expect, it } from 'vitest'
import { parseLine, shortUpdate } from '../../src/server/transcript.ts'
import type { RawEvent } from '../../src/server/transcript.ts'
import * as fx from '../fixtures.ts'

const events = (line: string) => parseLine(line).events
const only = <T extends RawEvent['type']>(line: string, type: T) =>
  events(line).filter((e): e is Extract<RawEvent, { type: T }> => e.type === type)

describe('parseLine', () => {
  it('reads session facts', () => {
    expect(only(fx.userTurn('hi', { cwd: '/x/ever-news' }), 'session')).toEqual([{ type: 'session', sessionId: 's1', cwd: '/x/ever-news' }])
    expect(events(fx.agentSetting('ever-admin-liaison'))).toEqual([{ type: 'session', sessionId: 's1', agent: 'ever-admin-liaison' }])
    expect(events(fx.agentName('Fix login'))).toEqual([{ type: 'session', sessionId: 's1', name: 'Fix login' }])
  })
  it('reads a sent message', () => {
    expect(only(fx.sent('ever-news-liaison', 'Hello\nthere', { id: 't1', summary: 'Greeting' }), 'sent')).toEqual([
      { type: 'sent', sessionId: 's1', toolUseId: 't1', at: '2026-01-02T10:00:00.000Z', to: 'ever-news-liaison', text: 'Hello\nthere', summary: 'Greeting' }])
  })
  it('keeps a structured message as its JSON', () => {
    expect(only(fx.sent('x', { type: 'stop' }), 'sent')[0]!.text).toBe('{"type":"stop"}')
  })
  it('reads the result of a send', () => {
    expect(only(fx.sentOk('t1', 'm1'), 'sentResult')).toEqual([{ type: 'sentResult', sessionId: 's1', toolUseId: 't1', ok: true, msgId: 'm1' }])
    expect(only(fx.toolResult('t1', { success: false }), 'sentResult')[0]).toMatchObject({ ok: false, msgId: null })
    expect(only(fx.toolResult('t1', 'denied', { isError: true }), 'sentResult')[0]).toMatchObject({ ok: false })
  })
  it('reads a received message word for word', () => {
    const text = 'Line 1\n<b>x</b>  two spaces'
    const e = only(fx.received(text, { msgId: 'm1', name: 'Bob' }), 'received')
    expect(e).toEqual([expect.objectContaining({ text, msgId: 'm1', fromName: 'Bob', fromAddress: 'uds:/tmp/cc-socks/1.sock' })])
  })
  it('reads a message that arrived while the agent was busy', () => {
    expect(only(fx.receivedWhileBusy('Hi', { msgId: 'm2' }), 'received')).toEqual([expect.objectContaining({ text: 'Hi', msgId: 'm2' })])
  })
  it('leaves out subagent reports', () => {
    expect(only(fx.received('done', { origin: { senderTaskId: 'a1', handback: true } }), 'received')).toEqual([])
    expect(only(fx.receivedWhileBusy('done', { origin: { senderTaskId: 'a1' } }), 'received')).toEqual([])
  })
  it('knows the subagents a session started', () => {
    expect(only(fx.toolUse('Agent', { name: 'helper', prompt: 'x' }), 'subagent')).toEqual([{ type: 'subagent', sessionId: 's1', ids: ['helper'] }])
    expect(only(fx.toolResult('t1', { agentId: 'a0123456789abcdef' }), 'subagent')).toEqual([{ type: 'subagent', sessionId: 's1', ids: ['a0123456789abcdef'] }])
  })
  it('reads recaps', () => {
    expect(only(fx.recap('Built it.'), 'recap')).toEqual([expect.objectContaining({ text: 'Built it.' })])
  })
  it('notices writes to the inbox, but not reads or mentions', () => {
    const p = '/x/ever-admin/.claude/liaison/inbox.md'
    expect(only(fx.toolUse('Edit', { file_path: p }), 'inboxTouch')).toHaveLength(1)
    expect(only(fx.toolUse('Bash', { command: `echo "- hi" >> ${p}` }), 'inboxTouch')).toHaveLength(1)
    expect(only(fx.toolUse('Read', { file_path: p }), 'inboxTouch')).toEqual([])
    expect(only(fx.toolUse('Bash', { command: `cat ${p}` }), 'inboxTouch')).toEqual([])
    expect(only(fx.sent('x', `see ${p}`), 'inboxTouch')).toEqual([])
  })
  it('gives nothing for user turns and other tools except session facts', () => {
    expect(events(fx.userTurn('secret plan')).map((e) => e.type)).toEqual(['session', 'typed'])
    expect(events(fx.toolUse('Bash', { command: 'ls' })).map((e) => e.type)).toEqual(['session'])
  })
  it('copes with broken and unknown lines', () => {
    expect(parseLine('{broken')).toEqual({ events: [], problem: expect.any(String) })
    expect(parseLine('{"type":"new-thing"}')).toEqual({ events: [], problem: null })
    expect(parseLine('')).toEqual({ events: [], problem: null })
    expect(parseLine('null')).toEqual({ events: [], problem: null })
  })
  it('reports messages it cannot read', () => {
    expect(parseLine(fx.received(undefined)).problem).toMatch(/message/)
    expect(parseLine(fx.toolUse('SendMessage', { recipient: 'x' })).problem).toMatch(/message/)
  })
})

describe('shortUpdate', () => {
  it('keeps the first sentence and drops the rest', () => {
    expect(shortUpdate('Built docs/a.md v2.1 and merged it. Next, tell me what to do. (turn off recaps in /config)')).toBe('Built docs/a.md v2.1 and merged it.')
    expect(shortUpdate('All tests pass')).toBe('All tests pass')
    expect(shortUpdate('All tests pass (turn off recaps in /config)')).toBe('All tests pass')
  })
})
