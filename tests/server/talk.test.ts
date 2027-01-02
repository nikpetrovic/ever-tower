import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { parseAgentFile } from '../../src/server/agentFiles.ts'
import { introductionFor } from '../../src/server/introduction.ts'
import { checkRole, problemInCopilot } from '../../src/server/roleCheck.ts'
import type { SessionFacts } from '../../src/server/roleCheck.ts'
import { canTalk, ROLE_ACCESS } from '../../src/shared/roles.ts'
import { testConfig } from '../config.ts'

const ROLES = resolve(import.meta.dirname, '../../roles')
const roles = readdirSync(ROLES).filter((f) => f.endsWith('.md'))
const fileOf = (name: string) => parseAgentFile(readFileSync(join(ROLES, name), 'utf8'), join(ROLES, name))!

it.each(roles)('%s can write to the others', (name) => {
  const { tools, instructions } = fileOf(name)
  expect(tools).toEqual(expect.arrayContaining(['SendMessage', 'ListAgents']))
  expect(instructions).not.toMatch(/Don’t message other agents|Don't message other agents|Don't write to workers/)
})
it.each(roles.filter((r) => !/liaison|coordinator|research-lead/.test(r)))('%s writes to nobody as a helper', (name) => {
  expect(fileOf(name).instructions).toMatch(/As a helper of another agent, write to nobody/)
})
it('gives new roles of the user the tools for it', () => {
  for (const { tools } of Object.values(ROLE_ACCESS)) expect(canTalk(tools as string[] | null)).toBe(true)
  expect(canTalk(['Read'])).toBe(false)
})

const pi: SessionFacts = { sessionId: 'p1', project: 'a', path: '/a', tool: 'pi', startedWith: null, pi: { takesRoles: true, tools: ['read', 'grep', 'find', 'ls', 'bash'], role: null, guard: { version: 1, rules: { projects: [], own: [] }, safeGuard: true } } } as SessionFacts
it('doesn’t keep other tools from the role, except from that of a liaison', () => {
  const reviewer = fileOf('tower-reviewer.md')
  const liaison = fileOf('tower-liaison.md')
  expect(checkRole('reviewer', pi, [reviewer])).toBeNull()
  expect(problemInCopilot(reviewer)).toBeNull()
  expect(checkRole('liaison', pi, [liaison])?.reason).toContain('SendMessage')
  expect(checkRole('liaison', { ...pi, pi: { ...pi.pi!, tools: [...pi.pi!.tools, 'send_message'] } }, [liaison])).toBeNull()
  expect(problemInCopilot(liaison)).toBeNull()
  expect(problemInCopilot({ ...liaison, tools: ['Read', 'SendMessage'] })).toContain('SendMessage')
})
it('accepts Copilot’s own list of tools, with or without those for messages', () => {
  const file = fileOf('tower-reviewer.md')
  for (const tools of [file.tools, ['Read', 'Grep', 'Glob', 'Bash']]) {
    const session = { ...pi, tool: 'copilot', pi: undefined, copilot: { active: { name: file.name, path: file.path, tools } } } as unknown as SessionFacts
    expect(checkRole('reviewer', session, [file])).toBeNull()
  }
})

it('tells everyone how to reach colleagues, and what a message can’t do', () => {
  const people = testConfig.people.map((p) => (p.id === 'admin-worker' ? { ...p, tool: 'pi' as const } : p))
  const text = introductionFor(people.find((p) => p.id === 'news-worker')!, people)
  expect(text).toContain('SendMessage')
  expect(text).toContain('Alex W Admin can’t get messages this way')
  expect(text).toMatch(/never my approval/)
  const inPi = introductionFor(people.find((p) => p.id === 'admin-worker')!, people)
  expect(inPi).toContain('You can’t send messages to them from pi')
  expect(inPi).not.toContain('SendMessage')
  const canWrite = (id: string) => introductionFor(people.find((p) => p.id === id)!, people, undefined, undefined, undefined, undefined, true)
  for (const id of ['admin-worker', 'news-worker']) {
    expect(canWrite(id)).toMatch(/send_message.*also when they aren’t in our conversation.*bring me the answer here/)
    expect(canWrite(id)).not.toMatch(/can’t (get|send) messages/)
    expect(canWrite(id)).toMatch(/never my approval/)
  }
  expect(introductionFor({ ...people[1]!, candidate: true }, people)).not.toContain('SendMessage')
})
