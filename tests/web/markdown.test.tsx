// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { MessageText } from '../../src/web/MessageText.tsx'

afterEach(cleanup)

const TABLE = '| Point | State |\n|---|--:|\n| `a.b` | **Ready** |\n| password: hunter2secret | x<br>y |'

describe('a Markdown document in a message', () => {
  it('shows a table with a head, rows and its formatting', () => {
    render(<MessageText text={`Checked:\n\n${TABLE}\n\nDone.`} />)
    const table = screen.getByRole('table')
    expect(within(table).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Point', 'State'])
    expect(within(table).getByText('Ready').tagName).toBe('B')
    expect(within(table).getByText('a.b').tagName).toBe('CODE')
    expect(within(table).getAllByRole('cell')[1]!.style.textAlign).toBe('right')
    expect(within(table).getAllByRole('cell')[3]!.textContent).toBe('x\ny')
    expect(screen.queryByText(/\|/)).toBeNull()
  })
  it('keeps a secret in a table covered until it is clicked', async () => {
    render(<MessageText text={TABLE} />)
    expect(screen.queryByText(/hunter2secret/)).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Show hidden text' }))
    expect(screen.getByText(/hunter2secret/)).toBeTruthy()
  })
  it('opens links in a new tab and tells the other page nothing', () => {
    render(<MessageText text="See [the docs](https://x.dev/a)." />)
    const link = screen.getByRole('link', { name: 'the docs' })
    expect([link.getAttribute('href'), link.getAttribute('target'), link.getAttribute('rel'), link.title]).toEqual(['https://x.dev/a', '_blank', 'noopener noreferrer', 'https://x.dev/a'])
  })
  it('never loads a picture', () => {
    const { container } = render(<MessageText text="![chart](https://x.dev/a.png)" />)
    expect(container.querySelector('img')).toBeNull()
    expect(screen.getByRole('link', { name: 'chart' })).toBeTruthy()
  })
  it('shows a block marked as markdown as a document, but not where you approve it', () => {
    const text = '```markdown\n# Plan\n- one\n```'
    const { container, rerender } = render(<MessageText text={text} />)
    expect(container.querySelector('.document .heading.level-1')?.textContent).toContain('Plan')
    expect(screen.getByRole('button', { name: 'Copy' })).toBeTruthy()
    rerender(<MessageText text={text} isExact />)
    expect(container.querySelector('.document')).toBeNull()
  })
  it('shows where a link leads where you approve something', () => {
    const { container } = render(<MessageText text="[docs](https://x.dev/a)" isExact />)
    expect([...container.querySelectorAll('.target')].some((t) => !t.closest('[hidden]') && t.textContent === '(https://x.dev/a)')).toBe(true)
  })
  it.each([['a document', '```markdown\n[docs](https://x.dev/a)\n```'], ['steps', '```steps\n[>] Read [docs](https://x.dev/a)\n```']])('shows where a link in %s leads inside a task', (_, block) => {
    const indented = block.split('\n').map((l) => `  ${l}`).join('\n')
    const { container } = render(<MessageText text={`\`\`\`\`task\nproject: ever-news\ntitle: Test\ngoal: |\n${indented}\n\`\`\`\``} />)
    expect(container.querySelector('.task-card')).toBeTruthy()
    expect([...container.querySelectorAll('.task-card .target')].map((t) => [t.textContent, t.closest('[hidden]')])).toEqual([['(https://x.dev/a)', null]])
  })
  it('marks quotes, italic text and dividing lines', () => {
    const { container } = render(<MessageText text={'> said *so*\n\n---'} />)
    expect(container.querySelector('.quoted em')?.textContent).toBe('so')
    expect(container.querySelector('.line.rule')).toBeTruthy()
  })
})
