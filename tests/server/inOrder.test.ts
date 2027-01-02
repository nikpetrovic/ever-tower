import { expect, it, vi } from 'vitest'
import { inOrder } from '../../src/server/inOrder.ts'

it('gives everyone the events in the order in which they happened, also when a listener causes the next one', () => {
  const seen: string[] = []
  const emit = inOrder<string>((e) => {
    if (e === 'old') emit('new')
    seen.push(e)
  })
  emit('old')
  expect(seen).toEqual(['old', 'new'])
})
it('goes on after a listener has failed', () => {
  const deliver = vi.fn((e: string) => { if (e === 'bad') { emit('next'); throw new Error('no') } })
  const emit = inOrder<string>(deliver)
  expect(() => emit('bad')).toThrow('no')
  emit('last')
  expect(deliver.mock.calls.map(([e]) => e)).toEqual(['bad', 'next', 'last'])
})
