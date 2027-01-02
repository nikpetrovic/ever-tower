import { describe, expect, it } from 'vitest'
import type { AgentFile } from '../../src/server/agentFiles.ts'
import { checkRole, piRoleFor, restartCommand } from '../../src/server/roleCheck.ts'
import type { SessionFacts } from '../../src/server/roleCheck.ts'

const file = (o: Partial<AgentFile> = {}): AgentFile => ({ name: 'researcher', description: 'd', instructions: 'Find it.', tools: ['Read', 'Glob', 'WebSearch'], denied: [], path: '/p/researcher.md', ...o })
const claude = (startedWith: string | null | undefined, o: Partial<SessionFacts> = {}): SessionFacts => ({ tool: 'claude', sessionId: 'ab-12', path: "/x/it's news", project: 'news', startedWith, ...o })
const pi = (o: Partial<NonNullable<SessionFacts['pi']>> = {}): SessionFacts => ({ tool: 'pi', sessionId: 'p1', path: '/x/news', project: 'news', startedWith: null, pi: { takesRoles: true, tools: ['read', 'find', 'ls', 'web_search', 'bash'], role: null, guard: { version: 1, rules: { projects: [], own: [] }, safeGuard: true }, ...o } })
const commands = (o: ReturnType<typeof checkRole>) => o!.ways.flatMap((w) => w.steps.flatMap((s) => s.command ?? []))

describe('a role in Claude Code', () => {
  it('works only in a session that was started with it', () => {
    expect(checkRole('researcher', claude('researcher'), [file()])).toBeNull()
    expect(checkRole('Security Auditor', claude('security-auditor'), [file({ name: 'security-auditor' })])).toBeNull()
    expect(checkRole('Researcher', claude('Researcher'), [file({ name: 'Researcher' })])).toBeNull()
  })
  it('is lost when the agent file is gone, although the session was started with it', () => {
    expect(checkRole('researcher', claude('researcher'), [])!.reason).toMatch(/no instructions/)
  })
  it('otherwise needs a restart with the history, or a new session', () => {
    for (const started of [null, 'planner']) {
      const problem = checkRole('researcher', claude(started), [file()])
      expect(problem!.reason).toMatch(/while it is running|started with/)
      expect(commands(problem)).toEqual(["cd '/x/it'\\''s news' && claude --resume ab-12 --agent researcher", "cd '/x/it'\\''s news' && claude --agent researcher"])
    }
  })
  it('can’t be chosen without instructions', () => {
    const problem = checkRole('writer', claude(null), [file()])
    expect(problem!.reason).toMatch(/no instructions/)
    expect(problem!.ways[0]!.steps[0]!.text).toContain('~/.claude/agents/writer.md')
  })
  it('waits until it is known how the session was started', () => {
    expect(checkRole('worker', claude(undefined), [])!.reason).toMatch(/can’t tell yet/)
  })
  it('worker is a session without an agent', () => {
    expect(checkRole('worker', claude(null), [])).toBeNull()
    expect(commands(checkRole('worker', claude('researcher'), []))).toEqual(["cd '/x/it'\\''s news' && claude"])
  })
  it('liaison goes by the project’s own agent', () => {
    expect(checkRole('liaison', claude('news-liaison'), [file({ name: 'news-liaison' })])).toBeNull()
    expect(checkRole('liaison', claude('boss', { liaisonAgent: 'boss' }), [file({ name: 'boss' })])).toBeNull()
    expect(commands(checkRole('liaison', claude(null), [file({ name: 'news-liaison' })]))[0]).toContain('--agent news-liaison')
  })
  it('is blocked when its limits can’t be understood, also in a session that has it', () => {
    const problem = checkRole('researcher', claude('researcher'), [file({ unclear: 'Line 3: odd.' })])
    expect(problem!.reason).toMatch(/can’t tell/)
    expect(problem!.ways[0]!.steps[0]!.text).toContain('/p/researcher.md')
    expect(problem!.ways[0]!.steps[0]!.text).toContain('Line 3: odd.')
    expect(checkRole('researcher', pi(), [file({ unclear: 'Line 3: odd.' })])).toEqual(problem)
  })
  it('never puts a strange session id into a command', () => {
    expect(commands(checkRole('liaison', claude(null, { project: 'My $(x)' }), [file({ name: 'My $(x)-liaison' })]))[0]).toMatch(/--agent 'My \$\(x\)-liaison'$/)
    expect(commands(checkRole('researcher', claude(null, { sessionId: 'x; rm' }), [file()]))).toHaveLength(1)
  })
})

describe('a role in pi', () => {
  it('works when the add-on can apply it and every tool is there', () => {
    expect(checkRole('researcher', pi(), [file()])).toBeNull()
    expect(checkRole('worker', pi({ takesRoles: false }), [])).toBeNull()
  })
  it('needs an add-on that asks before serious things, also for a worker', () => {
    for (const guard of [undefined, { version: 0, rules: null, safeGuard: true }]) {
      const problem = checkRole('worker', pi({ guard }), [])
      expect(problem!.reason).toMatch(/safety check has failed/)
      expect(commands(problem)).toEqual([expect.stringMatching(/^cp .*pi\/ever-tower\.ts.* ~\/\.pi\/agent\/extensions\/$/)])
    }
  })
  it('needs the current add-on', () => {
    const problem = checkRole('researcher', pi({ takesRoles: false }), [file()])
    expect(problem!.reason).toMatch(/add-on/)
    expect(commands(problem)).toEqual([expect.stringMatching(/^cp .*pi\/ever-tower\.ts.* ~\/\.pi\/agent\/extensions\/$/)])
  })
  it('names the tools that are missing, also those it can’t translate', () => {
    expect(checkRole('researcher', pi({ tools: ['read', 'find', 'ls'] }), [file({ tools: ['Read', 'WebSearch', 'Bash(git *)', 'mcp__x__y'] })])!.reason).toMatch(/WebSearch, Bash\(git \*\) and mcp__x__y/)
  })
  it('refuses a list of forbidden tools, because others could do the same', () => {
    expect(checkRole('researcher', pi(), [file({ tools: null, denied: ['Write'] })])!.reason).toMatch(/disallowedTools/)
  })
  it('gets its instructions and only its own tools', () => {
    const role = piRoleFor('researcher', pi(), [file()])!
    expect(role).toMatchObject({ name: 'researcher', text: 'Find it.', tools: ['read', 'find', 'ls', 'web_search'] })
    expect(piRoleFor('researcher', pi(), [file({ instructions: 'Other.' })])!.print).not.toBe(role.print)
    expect(piRoleFor('researcher', pi(), [file({ tools: null })])!.tools).toBeNull()
    expect(piRoleFor('worker', pi(), [])).toBeNull()
  })
})

it('gives the command that brings someone back', () => {
  expect(restartCommand('pi', 'p1', '/x/news')).toBe("cd '/x/news' && pi --session p1")
  expect(restartCommand('claude', 'ab-12', '/x')).toBe("cd '/x' && claude --resume ab-12")
  expect(restartCommand('pi', '$(x)', '/x')).toBeNull()
})
