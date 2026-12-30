import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { MEN, WOMEN } from '../../src/shared/names.ts'
import { isManIn, isUploaded, namesFor, PORTRAITS, portraitsFor, suggestName } from '../../src/shared/portraits.ts'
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
describe('on every installation', () => {
  const [a, b] = ['one', 'two'].map((seed) => portraitsFor('researcher', [], [], null, seed))
  it('has other names and another order, but always the same ones for itself', () => {
    expect(a!.map((p) => p.firstName)).not.toEqual(b!.map((p) => p.firstName))
    expect(a!.map((p) => p.photo)).not.toEqual(b!.map((p) => p.photo))
    expect(portraitsFor('researcher', [], [], null, 'one')).toEqual(a)
  })
  it('gives every photo a name of its own that fits', () => {
    for (const seed of Array.from({ length: 50 }, (_, i) => `s${i}`)) {
      const all = portraitsFor('researcher', [], [], null, seed)
      expect(new Set(all.map((p) => p.firstName)).size).toBe(PORTRAITS.length)
      expect(all.every((p) => (p.isMan ? MEN : WOMEN).includes(p.firstName))).toBe(true)
    }
    expect(MEN.filter((n) => WOMEN.includes(n))).toEqual([])
    expect([new Set(MEN).size, new Set(WOMEN).size]).toEqual([MEN.length, WOMEN.length])
  })
  it('skips names that someone has, and has some for own photos too', () => {
    const [first] = a!
    const taken = { ...testConfig.people[0]!, name: `${first!.firstName} W News` }
    expect(portraitsFor('researcher', [taken], [], null, 'one').map((p) => p.firstName)).not.toContain(first!.firstName)
    expect(namesFor('/photos/x.jpg', false, [], 'one').every((n) => WOMEN.includes(n))).toBe(true)
  })
})

describe('photos created here', () => {
  const photo = (kind: string, n: number) => `/photos/${kind}-00000000-0000-4000-8000-00000000000${n}.png`
  const created = [photo('woman', 1), photo('man', 2), photo('man', 3)]
  it('come first, with names of their own, and the included ones stay behind them', () => {
    const all = portraitsFor('researcher', [], [], null, 'here', created)
    expect(all.slice(0, 3).map((p) => [p.photo, p.isMan])).toEqual([[created[0], false], [created[1], true], [created[2], true]])
    expect(all.slice(3)).toEqual(portraitsFor('researcher', [], [], null, 'here'))
    expect(new Set(all.map((p) => p.firstName)).size).toBe(all.length)
  })
  it('follow the same rules', () => {
    expect(portraitsFor('worker', [], [created[1]!], null, 'here', created)[0]!.photo).toBe(created[2])
    expect(portraitsFor('liaison', [], [], null, 'here', created).filter((p) => created.includes(p.photo)).map((p) => p.photo)).toEqual([created[0]])
    expect([isManIn(created[0]!), isManIn(created[1]!), isUploaded(created[0]!), isManIn('/photos/man-x.png'), isUploaded('/photos/00000000-0000-4000-8000-000000000001.png')]).toEqual([false, true, false, null, true])
  })
})
