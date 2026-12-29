import { describe, expect, it } from 'vitest'
import { withoutSecrets } from '../../src/shared/mask.ts'
import { addressedAt, hasSignal, inParts, isOnlySignal } from '../../src/shared/signal.ts'

const [marina, nora, marinaB] = [{ name: 'Marina R News' }, { name: 'Nora L News' }, { name: 'Marina B Admin' }]

describe('Signal', () => {
  it('knows the conversations it is in', () => {
    expect(hasSignal({ id: 'c', members: ['signal', 'a'] })).toBe(true)
    expect(hasSignal({ id: 'everything', members: 'all' })).toBe(false)
    expect(isOnlySignal({ id: 'c', members: ['signal'] })).toBe(true)
    expect(isOnlySignal({ id: 'c', members: ['signal', 'a'] })).toBe(false)
  })
  it('sends a long text in parts and loses nothing', () => {
    expect(inParts('Short')).toEqual(['Short'])
    expect(inParts('   ')).toEqual([])
    const words = Array.from({ length: 900 }, (_, i) => `wörd${i}`).join(' ')
    const parts = inParts(words)
    expect(parts.length).toBeGreaterThan(2)
    expect(parts[0]).toMatch(/^\(1\/\d\) wörd0 /)
    expect(parts.every((p) => new TextEncoder().encode(p).length < 1900)).toBe(true)
    expect(parts.map((p) => p.replace(/^\(\d+\/\d+\) /, '')).join(' ')).toBe(words)
    expect(inParts('😀'.repeat(10), 9).map((p) => p.replace(/^\(\d+\/\d+\) /, ''))).toEqual(['😀😀', '😀😀', '😀😀', '😀😀', '😀😀'])
  })
  it('finds whom a message is for', () => {
    expect(addressedAt('Go on', [marina, nora])).toEqual({ to: [marina, nora] })
    expect(addressedAt('@marina go on', [marina, nora])).toEqual({ to: [marina] })
    expect(addressedAt('@Marina R News, @nora: go on', [marina, nora])).toEqual({ to: [marina, nora] })
    expect(addressedAt('@all go on', [marina, nora])).toEqual({ to: [marina, nora] })
    expect(addressedAt('Ask @nora', [marina, nora])).toEqual({ to: [marina, nora] })
  })
  it('doesn’t guess', () => {
    expect(addressedAt('@Marina go on', [marina, marinaB])).toEqual({ unknown: '@Marina' })
    expect(addressedAt('@Marta go on', [marina, nora])).toEqual({ unknown: '@Marta' })
  })
  it('leaves out secrets', () => {
    expect(withoutSecrets('password: "hunter2000" and more')).toBe('password: "[hidden]" and more')
  })
})
