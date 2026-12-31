import { expect, it } from 'vitest'
import { tasksIn, taskText } from '../../src/shared/tasks.ts'

const block = (body: string) => `\`\`\`task\n${body}\n\`\`\``
const FULL = `project: shop
title: Export: all orders
goal: |
  A button downloads all orders.

  - with a header
not included: |
  PDF
done when: |
  The file has every order.`

it('reads a task from a reply', () => {
  expect(tasksIn(`Here it is.\n\n${block(FULL)}\n\nAnything else?`)).toEqual([
    { project: 'shop', title: 'Export: all orders', goal: 'A button downloads all orders.\n\n- with a header', notIncluded: 'PDF', doneWhen: 'The file has every order.' },
  ])
})
it('reads several tasks, and text on the same line as its name', () => {
  const found = tasksIn(`${block('project: shop\ntitle: One\ngoal: First')}\n${block('Project: news\nTitle: Two\nGoal: Second\nDone when: It works')}`)
  expect(found.map((t) => [t.project, t.title, t.goal, t.notIncluded, t.doneWhen])).toEqual([['shop', 'One', 'First', '', ''], ['news', 'Two', 'Second', '', 'It works']])
})
it('keeps lines inside a text that look like a name', () => {
  expect(tasksIn(block('project: shop\ntitle: One\ngoal: |\n  Show this:\n  title: Hello'))[0]).toMatchObject({ title: 'One', goal: 'Show this:\ntitle: Hello' })
})
it('ignores what is unfinished or incomplete', () => {
  expect(tasksIn('```task\nproject: shop\ntitle: One\ngoal: First')).toEqual([])
  expect(tasksIn(block('project: shop\ngoal: First'))).toEqual([])
  expect(tasksIn(block('title: One\ngoal: First'))).toEqual([])
  expect(tasksIn(block('project: shop\ntitle: One'))).toEqual([])
  expect(tasksIn('```yaml\nproject: shop\ntitle: One\ngoal: First\n```')).toEqual([])
})
it('ignores an example inside another code block', () => {
  expect(tasksIn(`\`\`\`\`md\n${block(FULL)}\n\`\`\`\``)).toEqual([])
})
it('writes a task for the worker, without empty parts', () => {
  expect(taskText({ title: 'One', goal: 'First', notIncluded: '', doneWhen: 'It works' })).toBe('Task: One\n\nGoal:\nFirst\n\nDone when:\nIt works')
})
it('reads which tasks belong together, and in which order', () => {
  const [first, second] = tasksIn(`${block('request: Sports\nproject: shop\ntitle: Find, and compare\nshow me first: yes\ngoal: G')}\n${block('request: Sports\nproject: news\ntitle: Show\nafter: |\n  Find, and compare\n  - Store\ngoal: G')}`)
  expect(first).toMatchObject({ request: 'Sports', after: [], showFirst: true })
  expect(second).toMatchObject({ request: 'Sports', after: ['Find, and compare', 'Store'], showFirst: false })
})
