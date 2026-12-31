import { expect, it } from 'vitest'
import { currentStep, doneOf, percentOf, stepsIn, withoutSteps } from '../../src/shared/steps.ts'

const block = (...lines: string[]) => ['```steps', ...lines, '```'].join('\n')

it('reads the last list of steps, with or without bullets', () => {
  const steps = stepsIn(`Plan:\n${block('[ ] Old')}\nNow:\n${block('- [x] Read the contract', '2. [>] Check the server', '[ ] Report', 'not a step')}\nGoing on.`)
  expect(steps).toEqual([{ text: 'Read the contract', mark: 'done' }, { text: 'Check the server', mark: 'now' }, { text: 'Report', mark: 'open' }])
  expect([doneOf(steps!), percentOf(steps!), currentStep(steps!)?.text]).toEqual([1, 33, 'Check the server'])
})
it('takes nothing else for steps', () => {
  expect(stepsIn('- [x] A normal list')).toBeNull()
  expect(stepsIn('```steps\n[x] Not finished being written')).toBeNull()
  expect(stepsIn(block('Nothing here'))).toBeNull()
})
it('never rounds up to 100, and limits what it takes', () => {
  const many = stepsIn(block(...Array.from({ length: 40 }, (_, i) => `[${i ? 'x' : ' '}] ${'long '.repeat(80)}`)))!
  expect(many).toHaveLength(20)
  expect(many[0]!.text.length).toBeLessThanOrEqual(160)
  expect(percentOf(many)).toBe(95)
  expect(currentStep([{ text: 'a', mark: 'done' }])).toBeUndefined()
})
it('leaves the list out of a text', () => {
  expect(withoutSteps(`Done.\n\n${block('[x] A')}\n\nBye`)).toBe('Done.\n\nBye')
})
