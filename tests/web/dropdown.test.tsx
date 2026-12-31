// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { Dropdown } from '../../src/web/Dropdown.tsx'
import { Modal } from '../../src/web/Modal.tsx'

afterEach(cleanup)
const OPTIONS = [{ value: 'w', label: 'worker' }, { value: 'l', label: 'liaison', note: 'not possible yet' }, { value: 'c', label: 'code quality auditor' }, { value: 'x', label: 'writer' }]
const changed = vi.fn()
const closed = vi.fn()
function Page({ first = 'w', disabled = false }: { first?: string; disabled?: boolean }) {
  const [value, setValue] = useState(first)
  return <Modal label="Window" className="dialog" onClose={closed}><label htmlFor="r">Role</label><Dropdown id="r" disabled={disabled} value={value} options={OPTIONS} onChange={(v) => { changed(v); setValue(v) }} /><button type="button">Next</button></Modal>
}
const show = (props = {}) => { changed.mockClear(); closed.mockClear(); render(<Page {...props} />); return screen.getByRole('combobox', { name: 'Role' }) }
const list = () => screen.queryByRole('listbox')
const active = (field: HTMLElement) => document.getElementById(field.getAttribute('aria-activedescendant') ?? '')?.getAttribute('aria-label')

it('opens with a click, shows what is chosen, and closes after choosing', async () => {
  const field = show()
  expect(field.textContent).toBe('worker')
  await userEvent.click(field)
  expect(screen.getByRole('option', { selected: true }).textContent).toBe('worker')
  await userEvent.click(screen.getByRole('option', { name: 'liaison, not possible yet' }))
  expect(field.textContent).toBe('liaison not possible yet')
  expect([list(), document.activeElement]).toEqual([null, field])
  await userEvent.click(field)
  await userEvent.click(screen.getByRole('option', { selected: true }))
  expect(changed.mock.calls).toEqual([['l']])
})
it('works with the keys that browsers give their own', async () => {
  const field = show()
  field.focus()
  await userEvent.keyboard('{ArrowDown}')
  expect(active(field)).toBe('worker')
  await userEvent.keyboard('{ArrowUp}{ArrowDown}{ArrowDown}')
  expect(active(field)).toBe('code quality auditor')
  await userEvent.keyboard('{End}{ArrowDown}')
  expect(active(field)).toBe('writer')
  await userEvent.keyboard('{Home}{End}{Enter}')
  expect([field.textContent, list()]).toEqual(['writer', null])
  await userEvent.keyboard('code q')
  expect(active(field)).toBe('code quality auditor')
  await userEvent.keyboard('{Enter}')
  expect(field.textContent).toBe('code quality auditor')
})
it('closes with Escape without closing the window, and when you go on', async () => {
  const field = show()
  await userEvent.click(field)
  await userEvent.keyboard('{ArrowDown}{Escape}')
  expect([list(), closed.mock.calls.length, changed.mock.calls.length]).toEqual([null, 0, 0])
  await userEvent.keyboard('{Escape}')
  expect(closed).toHaveBeenCalledTimes(1)
  await userEvent.click(field)
  await userEvent.tab()
  expect([list(), document.activeElement?.textContent]).toEqual([null, 'Next'])
  await userEvent.click(field)
  window.dispatchEvent(new Event('resize'))
  await vi.waitFor(() => expect(list()).toBeNull())
})
it('says when nothing is chosen, and stays closed while it can’t be used', async () => {
  expect(show({ first: '' }).textContent).toBe('Choose')
  cleanup()
  await userEvent.click(show({ disabled: true }))
  expect(list()).toBeNull()
})
it('closes with a click outside, also in browsers that don’t focus a clicked button', () => {
  const field = show()
  // Unlike userEvent, this moves no focus, as in Safari.
  fireEvent.click(field)
  fireEvent.mouseDown(screen.getByRole('option', { name: 'writer' }))
  expect(list()).not.toBeNull()
  fireEvent.mouseDown(screen.getByRole('button', { name: 'Next' }))
  expect(list()).toBeNull()
})
it('closes only itself with a click beside the window, so that nothing written there is lost', () => {
  const field = show()
  const beside = document.querySelector('.backdrop')!
  fireEvent.click(field)
  fireEvent.mouseDown(beside)
  expect([list(), closed.mock.calls.length]).toEqual([null, 0])
  fireEvent.mouseDown(beside)
  expect(closed).toHaveBeenCalledTimes(1)
})
it('takes the focus when it is opened, so that the keys work', () => {
  const field = show()
  fireEvent.click(field)
  expect(document.activeElement).toBe(field)
})
