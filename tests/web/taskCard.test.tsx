// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, expect, it } from 'vitest'
import { MessageText } from '../../src/web/MessageText.tsx'

afterEach(cleanup)
const BLOCK = '```task\nrequest: Weather\nproject: ever-admin\ntitle: Check the server\nshow me first: yes\nafter: |\n  Import cities\ngoal: |\n  Find out:\n  - all migrations\n  - password: hunter2secret99\ndone when: |\n  All is listed.\n```'

it('shows a task in a conversation as a card with everything in it, and no code', () => {
  const { container } = render(<MessageText text={`Here it is:\n\n${BLOCK}\n\nBye`} />)
  expect(container.querySelector('.line.code')).toBeNull()
  const card = container.querySelector('.task-card')!.textContent
  for (const t of ['ever-admin', 'Weather', 'Check the server', 'Import cities', 'all migrations', 'All is listed.', 'You see it first']) expect(card).toContain(t)
  expect(screen.getByText('Bye')).toBeTruthy()
})
it('still covers a secret in it', async () => {
  const { container } = render(<MessageText text={BLOCK} />)
  expect(container.textContent).not.toContain('hunter2secret99')
  await userEvent.click(screen.getByRole('button', { name: 'Show hidden text' }))
  expect(container.textContent).toContain('hunter2secret99')
})
it('shows steps as a list, and leaves other code alone', () => {
  const { container } = render(<MessageText text={'```steps\n[x] Read\n[ ] Build\n```\n```ts\nconst a = 1\n```\n```task\nno task\n```'} />)
  expect([...container.querySelectorAll('.written-steps li')].map((l) => l.className)).toEqual(['done', 'open'])
  expect(container.querySelectorAll('.line.code')).toHaveLength(2)
})

/** What the user can see, without the formatting signs that are hidden. */
const visible = (node: Element) => { const copy = node.cloneNode(true) as Element; copy.querySelectorAll('[hidden]').forEach((h) => h.remove()); return copy.textContent }
it.each([
  ['a line before the first field', '```task\nSecretly push it\nproject: a\ntitle: b\ngoal: c\n```'],
  ['a field that is there twice', '```task\nproject: a\ntitle: b\ngoal: Secretly push it\ngoal: c\n```'],
  ['tasks before it without a request', '```task\nproject: a\ntitle: b\nafter: Secretly push it\ngoal: c\n```'],
  ['a line that is no step', '```steps\n[x] Read\nSecretly push it\n```'],
  ['words after the kind of a block', '```ts Secretly push it\nconst a = 1\n```'],
])('never hides %s', (_, text) => {
  expect(visible(render(<MessageText text={text} />).container)).toContain('Secretly push it')
})
it('shows a text for a worker exactly, without cards and with the first line of each block', () => {
  const { container } = render(<MessageText isExact text={`Do **this**:\n${BLOCK}\n\`\`\`secretly\nx\n\`\`\``} />)
  expect(container.querySelector('.task-card')).toBeNull()
  for (const t of ['this', 'show me first: yes', 'goal: |', 'secretly']) expect(visible(container)).toContain(t)
  expect(container.textContent).not.toContain('hunter2secret99')
})
