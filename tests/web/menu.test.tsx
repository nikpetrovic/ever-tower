// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { Tower } from '../../src/web/App.tsx'
import { towerState } from '../items.ts'

afterEach(cleanup)

it('begins with Home and Tasks, then your conversations, agents, and teams and groups', () => {
  render(<Tower state={towerState({ queue: { tasks: [], holdUps: {} } })} connected reload={async () => {}} />)
  const menu = document.querySelector('.sidebar')!
  expect([...menu.querySelectorAll('nav > button')].map((b) => b.textContent)).toEqual(['Home', 'Tasks'])
  expect([...menu.querySelectorAll('h2')].map((h) => h.textContent).slice(0, 3)).toEqual(['Your conversations', 'Agents', 'Teams and groups'])
})
