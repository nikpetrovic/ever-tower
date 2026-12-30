import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, expect, it, vi } from 'vitest'
import { createCollector } from '../../src/server/collector.ts'
import { projectOf, projectsOf } from '../../src/server/config.ts'
import type { Config } from '../../src/server/config.ts'
import type { PiRole, PiSession } from '../../src/server/piLink.ts'
import { openStore } from '../../src/server/store.ts'
import type { Store } from '../../src/server/store.ts'
import type { Step } from '../../src/shared/workflows.ts'
import { piConfig } from '../config.ts'
import * as pi from '../piFixtures.ts'

let root: string, config: Config, store: Store, session: PiSession, c: ReturnType<typeof createCollector>
const news = () => join(root, 'ever-news')
const instructions = (text: string, tools = 'Read, Bash') => writeFileSync(join(root, '.claude/agents/tester.md'), `---\nname: tester\ndescription: Tests.\ntools: ${tools}\n---\n\n${text}\n`)
const setPiHelpers = vi.fn(async (_id: string, helpers: PiRole[]) => { session = { ...session, helpers: helpers.map((h) => h.print) }; return true })
const step = (role: string, print?: string): Step => ({ id: role, role, task: 'x', when: { every: 1 }, then: 'worker', ...(print && { print }) })
const save = () => store.saveWorkflow({ id: 'w', repo: 'ever-news', name: 'A', isDefault: true, steps: [step('worker'), step('tester', c.helperFor('ever-news', 'tester').print!)] }, '2026-12-30T00:00:00Z')

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'tower-'))
  mkdirSync(join(root, '.claude/projects'), { recursive: true })
  mkdirSync(join(root, '.claude/agents'), { recursive: true })
  mkdirSync(news())
  config = { ...piConfig, claudeDir: join(root, '.claude'), repos: piConfig.repos.map((r) => ({ ...r, path: join(root, r.name) })), people: piConfig.people.filter((p) => p.id !== 'news-worker').map((p) => (p.id === 'max' ? { ...p, repo: 'ever-news' } : p)), pi: { dir: join(root, '.pi'), linkDir: join(root, 'link'), people: [{ path: news(), person: 'max' }] } }
  instructions('Test it.')
  store = openStore(':memory:', config)
  session = pi.open('p1', news(), { helpers: [] })
  setPiHelpers.mockClear()
  c = createCollector({ config, store, listAgents: async () => '[]', listPi: async () => [session], setPiHelpers })
  await c.refreshStates()
})

it('gives the worker’s session the helpers of its workflow once, and takes them away with it', async () => {
  save()
  await c.refreshStates(); await c.refreshStates()
  expect(setPiHelpers.mock.calls).toEqual([['p1', [expect.objectContaining({ name: 'tester', tools: ['read', 'bash'], text: expect.stringContaining('Test it.') })]]])
  store.deleteWorkflow({ id: 'w', repo: 'ever-news' })
  await c.refreshStates()
  expect(setPiHelpers).toHaveBeenLastCalledWith('p1', [])
})
it('stops offering a helper whose instructions have changed, until the workflow is saved again', async () => {
  save()
  await c.refreshStates()
  instructions('Do something else.')
  await c.refreshStates()
  expect(setPiHelpers).toHaveBeenLastCalledWith('p1', [])
  expect(c.helperFor('ever-news', 'tester', 'old').obstacle?.reason).toMatch(/have changed since/)
  expect(c.helperFor('ever-news', 'tester').text).toMatch(/^Tools: Read, Bash\n\n\s*Do something else/)
  save()
  await c.refreshStates()
  expect(setPiHelpers).toHaveBeenLastCalledWith('p1', [expect.objectContaining({ text: expect.stringContaining('something else') })])
})
it('knows the project of a pi session in a folder that isn’t in the list', () => {
  const outside: Config = { ...config, repos: [], people: config.people.map((p) => (p.id === 'max' ? { ...p, repo: 'eversoft' } : p)) }
  expect([projectOf(outside, 'p1', news()), projectOf(outside, 'p1', '/other'), projectOf(config, 'p1', news()), projectOf(config, 'p1', null)]).toEqual(['eversoft', null, 'ever-news', null])
  expect(projectsOf(outside)).toContain('eversoft')
})
it('says what is in the way: an older add-on, a closed session, or a tool pi doesn’t have', async () => {
  const reason = () => c.helperFor('ever-news', 'tester').obstacle?.reason
  expect(reason()).toBeUndefined()
  instructions('Test it.', 'Read, NotebookEdit')
  await c.refreshStates()
  expect(reason()).toMatch(/NotebookEdit/)
  const { helpers, ...older } = session
  session = older
  await c.refreshStates()
  expect(reason()).toMatch(/too old to start helpers/)
  c = createCollector({ config, store, listAgents: async () => '[]', listPi: async () => [] })
  await c.refreshStates()
  expect(reason()).toMatch(/isn’t open|Claude Code|instructions/)
})
