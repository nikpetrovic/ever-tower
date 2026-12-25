import { existsSync } from 'node:fs'
import { expect, it } from 'vitest'
import { PORTRAITS, portraitsFor, suggestName } from '../../src/shared/portraits.ts'
import { testConfig } from '../config.ts'

it('offers a worker only men, and others everyone, without photos or names that are taken', () => {
  expect(portraitsFor('Worker ', []).every((p) => p.isMan)).toBe(true)
  expect(portraitsFor('writer', []).some((p) => !p.isMan)).toBe(true)
  const leo = { ...testConfig.people[0]!, name: 'Leo W Tower' }
  expect(portraitsFor('worker', [leo]).map((p) => p.firstName)).not.toContain('Leo')
  expect(portraitsFor('worker', PORTRAITS.map((p) => ({ ...leo, photo: p.photo })))).not.toEqual([])
})
it('has every photo', () => {
  expect(PORTRAITS.filter((p) => !existsSync(`src/web/public${p.photo}`))).toEqual([])
})
it('suggests a name like the others', () => {
  const [leo] = PORTRAITS
  expect([suggestName(leo!, 'worker', 'ever-tower'), suggestName(leo!, 'liaison', 'eversoft'), suggestName(leo!, '', 'a/my_book')]).toEqual(['Leo W Tower', 'Leo L Eversoft', 'Leo Book'])
})
