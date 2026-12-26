import { existsSync } from 'node:fs'
import { expect, it } from 'vitest'
import { isManIn, PORTRAITS, portraitsFor, suggestName } from '../../src/shared/portraits.ts'
import { testConfig } from '../config.ts'

it('offers men for technical roles, women for liaisons, and both for others', () => {
  for (const role of ['Worker ', 'reviewer', 'security auditor', 'Backend developer']) expect(portraitsFor(role, [], []).every((p) => p.isMan)).toBe(true)
  expect(portraitsFor('Liaison', [], []).some((p) => p.isMan)).toBe(false)
  for (const role of ['writer', 'researcher', '']) expect(new Set(portraitsFor(role, [], []).map((p) => p.isMan)).size).toBe(2)
})
it('never offers photos and names that someone has or had', () => {
  const leo = { ...testConfig.people[0]!, name: 'Leo W Tower' }
  expect(portraitsFor('worker', [leo], ['/faces/ben.jpg']).map((p) => p.firstName)).toEqual(['Tom', 'David', 'Finn', 'Hugo'])
  expect(portraitsFor('worker', [], PORTRAITS.map((p) => p.photo))).toEqual([])
})
it('keeps the gender of someone who is replaced, also of a man who is a liaison', () => {
  expect(portraitsFor('liaison', [], [], true).every((p) => p.isMan)).toBe(true)
  expect(portraitsFor('researcher', [], [], false).some((p) => p.isMan)).toBe(false)
  // The user wants only men in technical roles, so there is no photo for her.
  expect(portraitsFor('worker', [], [], false)).toEqual([])
})
it('knows who is a man in every photo that comes with EverTower', () => {
  expect([isManIn('/faces/leo.jpg'), isManIn('/faces/robin.jpg'), isManIn('/faces/nora.jpg'), isManIn('/photos/x.jpg')]).toEqual([true, true, false, null])
})
it('has every photo', () => {
  expect(PORTRAITS.filter((p) => !existsSync(`src/web/public${p.photo}`))).toEqual([])
})
it('suggests a name like the others', () => {
  const [leo] = PORTRAITS
  expect([suggestName(leo!, 'worker', 'ever-tower'), suggestName(leo!, 'liaison', 'eversoft'), suggestName(leo!, '', 'a/my_book')]).toEqual(['Leo W Tower', 'Leo L Eversoft', 'Leo Book'])
})
