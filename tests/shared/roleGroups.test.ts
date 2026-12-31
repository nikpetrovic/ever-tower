import { expect, it } from 'vitest'
import { groupOf, iconOf } from '../../src/shared/roleGroups.ts'
import { DEFAULT_ROLES } from '../../src/shared/roles.ts'

it('gives every role that comes with EverTower an icon of its own', () => {
  expect(DEFAULT_ROLES.map((r) => iconOf(r.name))).toEqual(['helmet', 'talk', 'magnifier', 'pen', 'clipboard', 'list', 'link', 'play', 'shield', 'gauge', 'code', 'flask', 'person', 'telescope', 'seal'])
  expect([iconOf('Stock market researcher'), iconOf('Web designer'), iconOf('pilot')]).toEqual(['magnifier', 'palette', 'briefcase'])
})
it('puts roles of the user into a group of their own', () => {
  expect([groupOf({ id: 'x', name: 'reviewer' }), groupOf({ id: 'reviewer', name: 'reviewer' })]).toEqual(['Your own roles', 'Review and check'])
})
