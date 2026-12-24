// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TowerEvent, TowerState } from '../../src/shared/types.ts'
import { useTower } from '../../src/web/useTower.ts'
import { item, towerState } from '../items.ts'

class FakeEvents {
  static all: FakeEvents[] = []
  onopen = () => {}
  onerror = () => {}
  onmessage = (_: { data: string }) => {}
  closed = false
  constructor() { FakeEvents.all.push(this) }
  close() { this.closed = true }
  send(event: TowerEvent) { this.onmessage({ data: JSON.stringify(event) }) }
}
let answer: (state: TowerState) => void
const latest = () => FakeEvents.all.at(-1)!

beforeEach(() => {
  FakeEvents.all = []
  vi.stubGlobal('EventSource', FakeEvents)
  vi.stubGlobal('fetch', () => new Promise<Response>((done) => { answer = (s) => done(new Response(JSON.stringify(s))) }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers() })

describe('useTower', () => {
  it('adds, replaces and removes items as they arrive', async () => {
    const { result } = renderHook(useTower)
    const a = item({ id: 'a' }), b = item({ id: 'b' })
    act(() => latest().onopen())
    act(() => answer(towerState({ items: [a] })))
    await waitFor(() => expect(result.current.connected).toBe(true))
    act(() => latest().send({ type: 'items', items: [{ ...b, text: 'new' }], removed: ['a'] }))
    expect(result.current.state!.items.map((i) => i.text)).toEqual(['new'])
    act(() => latest().send({ type: 'warnings', warnings: ['w'] }))
    expect(result.current.state!.warnings).toEqual(['w'])
  })
  it('does not lose a message that arrives while the state is loading', async () => {
    const { result } = renderHook(useTower)
    act(() => latest().onopen())
    act(() => latest().send({ type: 'items', items: [item({ id: 'b' })], removed: [] }))
    act(() => answer(towerState({ items: [item({ id: 'a' })] })))
    await waitFor(() => expect(result.current.state?.items.map((i) => i.id)).toEqual(['a', 'b']))
  })
  it('connects again after an error and loads what was missed', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { result } = renderHook(useTower)
    act(() => latest().onopen())
    act(() => answer(towerState()))
    await waitFor(() => expect(result.current.connected).toBe(true))
    act(() => latest().onerror())
    expect(result.current.connected).toBe(false)
    expect(FakeEvents.all[0]!.closed).toBe(true)
    act(() => { vi.advanceTimersByTime(2000) })
    expect(FakeEvents.all).toHaveLength(2)
    act(() => latest().onopen())
    act(() => answer(towerState({ items: [item({ id: 'missed' })] })))
    await waitFor(() => expect(result.current.state!.items).toHaveLength(1))
  })
})
