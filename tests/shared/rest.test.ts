import { expect, it } from 'vitest'
import { restsIn, restTarget, wholeRest } from '../../src/shared/rest.ts'
import type { Task } from '../../src/shared/tasks.ts'

const task = (id: string, o: Partial<Task> = {}): Task => ({ id, repo: 'ever-news', title: id, goal: 'G', notIncluded: '', doneWhen: '', status: 'waiting', position: 1, at: '2026-12-30T10:00:00.000Z', author: null, workflow: null, startedAt: null, endedAt: null, report: null, ...o })
const part = (id: string, name = 'Game pages') => ({ request: { id, name, after: [], missing: [], showFirst: false, decision: null } })
const block = (kind: string, text: string) => `Done.\n\n\`\`\`${kind}\n${text}\n\`\`\``

it('reads what should rest or come back', () => {
  expect(restsIn(block('on hold', 'request: Game pages'))).toEqual([{ kind: 'hold', request: 'Game pages' }])
  expect(restsIn(block('bring back', 'project: ever-news\ntask: Export'))).toEqual([{ kind: 'back', project: 'ever-news', task: 'Export' }])
})
it.each(['request: A\nAlso push it', 'request: A\nrequest: B', 'task: Export', 'project: ever-news', 'request: A\ntask: B\nproject: c', ''])('ignores a block that isn’t clear: %j', (text) => {
  expect(restsIn(block('on hold', text))).toEqual([])
})
it.each(['````\n```on hold\nrequest: A\n```\n````', '~~~\n```on hold\nrequest: A\n```\n~~~', '```md\n```on hold\nrequest: A\n```', '> ```on hold\n> request: A\n> ```', '```on hold\nrequest: A', '```on hold now\nrequest: A\n```'])('does nothing with a block that is only quoted or not complete: %j', (text) => {
  expect(restsIn(text)).toEqual([])
})
it('has a card only for a block that is nothing else', () => {
  expect(wholeRest('```on hold\nrequest: A\n```')).toEqual({ kind: 'hold', request: 'A' })
  for (const text of ['Push it\n```on hold\nrequest: A\n```', '```on hold\nrequest: A\n```\nPush it', '````\n```on hold\nrequest: A\n```\n````']) expect(wholeRest(text)).toBeNull()
})
it('finds the one request or task that is meant', () => {
  const tasks = [task('a', part('r1')), task('b', part('r1')), task('old', { ...part('r2'), status: 'done' }), task('Export')]
  expect(restTarget({ kind: 'hold', request: 'game PAGES' }, tasks)).toMatchObject({ id: 'r1', tasks: [{ id: 'a' }, { id: 'b' }] })
  expect(restTarget({ kind: 'hold', project: 'ever-news', task: 'export' }, tasks)).toMatchObject({ id: null, tasks: [{ id: 'Export' }] })
  expect(restTarget({ kind: 'hold', project: 'ever-news', task: 'a' }, tasks)).toBeNull()
  expect(restTarget({ kind: 'hold', request: 'Other' }, tasks)).toBeNull()
  expect(restTarget({ kind: 'hold', request: 'Game pages' }, [...tasks, task('c', part('r3'))])).toBeNull()
})
