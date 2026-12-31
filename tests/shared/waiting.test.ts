import { expect, it } from 'vitest'
import type { Task } from '../../src/shared/tasks.ts'
import type { Item } from '../../src/shared/types.ts'
import { agoText, forUser, heldBack, sinceWhen, talksWithOutside, withoutAnswer } from '../../src/shared/waiting.ts'
import { testConfig } from '../config.ts'
import { item } from '../items.ts'

const henry = { ...testConfig.people[0]!, id: 'henry', role: 'coordinator', covers: ['ever-admin', 'ever-news'] }
const people = [...testConfig.people, henry]
const at = (min: number) => new Date(Date.UTC(2026, 11, 31, 10, min)).toISOString()
const said = (min: number, from: string, to: string, o: Partial<Item> = {}): Item => ({ ...item({ from, to }), id: `m${min}`, at: at(min), via: 'message', delivery: 'confirmed', ...o })
const open = (project: string, items: Item[], since = at(0)) => withoutAnswer(talksWithOutside(project, people, items, since)).map((t) => [t.item.id, t.direction])
const task = (id: string, o: Partial<Task> = {}): Task => ({ id, repo: 'ever-news', title: id, goal: 'G', notIncluded: '', doneWhen: '', status: 'waiting', position: 1, at: at(0), author: null, workflow: null, startedAt: null, endedAt: null, report: null, ...o })

it('sees a message from both sides until someone writes back', () => {
  const asked = said(1, 'admin-worker', 'news-worker')
  expect(open('ever-admin', [asked])).toEqual([['m1', 'out']])
  expect(open('ever-news', [asked])).toEqual([['m1', 'in']])
  const both = [asked, said(2, 'news-worker', 'admin-worker')]
  expect(open('ever-admin', both)).toEqual([['m2', 'in']])
  expect(open('ever-news', both)).toEqual([['m2', 'out']])
})
it('keeps agents outside apart, with the newest first', () => {
  expect(open('ever-admin', [said(1, 'admin-worker', 'news-worker'), said(3, 'henry', 'admin-worker')])).toEqual([['m3', 'in'], ['m1', 'out']])
})
it('leaves out talk inside the project, the user, failed and older messages', () => {
  expect(open('ever-admin', [said(1, 'admin-worker', 'admin-liaison'), { ...said(2, 'admin-worker', 'news-worker'), from: { type: 'you' } }, said(3, 'admin-worker', 'news-worker', { delivery: 'failed' }), said(4, 'admin-worker', 'news-worker', { via: 'note' })])).toEqual([])
  expect(open('ever-admin', [said(1, 'admin-worker', 'news-worker')], at(2))).toEqual([])
})
it('knows agents who aren’t in EverTower by their name', () => {
  expect(open('ever-admin', [{ ...said(1, 'admin-worker', 'news-worker'), to: { type: 'outside', name: 'Yap' } }])).toEqual([['m1', 'out']])
})
it('counts from the start of the task, or else the last two hours', () => {
  const now = Date.parse(at(180))
  expect(sinceWhen([task('a', { status: 'working', startedAt: at(5) }), task('b', { status: 'done', startedAt: at(1) })], now)).toBe(at(5))
  expect(sinceWhen([], now)).toBe(at(60))
})
it('finds what the user has to do, and what a queue waits for', () => {
  const part = { id: 'r', name: 'R', missing: [], showFirst: true, decision: null }
  const find = task('find', { repo: 'ever-admin', status: 'done', request: { ...part, after: [] } })
  const build = task('build', { request: { ...part, showFirst: false, after: ['find'] } })
  const asks = task('asks', { status: 'needsYou' })
  expect(forUser([find, asks], [find, build, asks]).map((t) => t.id)).toEqual(['find', 'asks'])
  expect(heldBack([task('free'), build], [find, build])).toMatchObject({ task: { id: 'build' }, why: expect.stringContaining('your decision') })
  expect(heldBack([task('free')], [])).toBeNull()
})
it('says how long ago something was', () => {
  const now = Date.parse(at(0))
  const ago = (min: number) => agoText(new Date(now - min * 60_000).toISOString(), now)
  expect([0, 5, 60, 60 * 30, 60 * 72, -3].map(ago)).toEqual(['just now', '5 min ago', '1 h ago', '1 day ago', '3 days ago', 'just now'])
})
