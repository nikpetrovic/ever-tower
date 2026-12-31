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
