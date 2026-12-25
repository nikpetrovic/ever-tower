// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LatestInLane } from '../../src/web/LatestInLane.tsx'
import { item } from '../items.ts'

afterEach(() => { cleanup(); vi.restoreAllMocks() })
const show = (message: Parameters<typeof item>[0] | null) => {
  // A list with a height, and none of its messages in sight.
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(400)
  const latest = message ? item(message) : null
  render(<div><div className="lane-heads"><LatestInLane item={latest} time="10:00" items={latest ? [latest] : []} onShow={() => {}} /></div></div>)
}

describe('the latest message at the top of "Others"', () => {
  it('is shown while no message of the lane is in sight', () => {
    show({ text: 'Hello there' })
    expect(screen.getByRole('button').textContent).toContain('Hello there')
  })
  it('never shows a password, also when only the summary has one', () => {
    const secret = 'password: hunter2hunter2'
    show({ text: `Long text. ${'More words. '.repeat(60)}`, summary: `The new ${secret}` })
    expect(screen.getByRole('button').textContent).not.toContain('hunter2')
    cleanup()
    show({ text: `The ${secret}` })
    expect(screen.getByRole('button').textContent).toContain('Click to read it.')
  })
  it('says so when there is none yet', () => {
    show(null)
    expect(screen.getByText('No messages yet.')).toBeTruthy()
  })
})
