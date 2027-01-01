// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SendBox } from '../../src/web/SendBox.tsx'

afterEach(cleanup)

describe('a text box that sends', () => {
  const show = (onKey?: () => boolean) => {
    const onEnter = vi.fn()
    render(<SendBox aria-label="Message" text="Hi" onText={() => {}} onEnter={onEnter} onKey={onKey} />)
    /** Whether the browser still does what it does by itself, such as a new line. */
    const press = (init: object) => fireEvent.keyDown(screen.getByLabelText('Message'), { key: 'Enter', ...init })
    return { onEnter, press }
  }
  it('sends with Enter, once however long it is held', () => {
    const { onEnter, press } = show()
    expect([press({}), press({ repeat: true })]).toEqual([false, false])
    expect(onEnter).toHaveBeenCalledTimes(1)
  })
  it.each([['Shift+Enter', { shiftKey: true }], ['the Enter that ends a composed character', { isComposing: true }], ['the same in Safari', { keyCode: 229 }], ['another key', { key: 'a' }]])('leaves %s to the browser', (_, init) => {
    const { onEnter, press } = show()
    expect(press(init)).toBe(true)
    expect(onEnter).not.toHaveBeenCalled()
  })
  it('doesn’t send when the key was for something else', () => {
    const { onEnter, press } = show(() => true)
    press({})
    expect(onEnter).not.toHaveBeenCalled()
  })
})
