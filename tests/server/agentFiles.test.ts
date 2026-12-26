import { chmodSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, expect, it, vi } from 'vitest'
import { parseAgentFile, readAgentFiles } from '../../src/server/agentFiles.ts'

let root: string
const write = (dir: string, file: string, text: string) => { mkdirSync(join(root, dir), { recursive: true }); writeFileSync(join(root, dir, file), text) }
const agent = (name: string, more = '', body = 'Do it.') => `---\nname: ${name}\ndescription: Finds things: all of them.\n${more}---\n${body}\n`
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'agents-')) })

it('reads the name, description, instructions and tools', () => {
  expect(parseAgentFile(agent('researcher', 'tools: Read, Bash(git log, git diff), WebSearch\n', 'One.\n\n---\nTwo.'), '/x.md'))
    .toEqual({ name: 'researcher', description: 'Finds things: all of them.', instructions: 'One.\n\n---\nTwo.', tools: ['Read', 'Bash(git log, git diff)', 'WebSearch'], denied: [], path: '/x.md' })
})
it('understands lists in every form', () => {
  expect(parseAgentFile(agent('a', 'tools: ["Read", \'Grep\']\ndisallowedTools:\n  - Write\n  - "Edit"\n'), 'x')).toMatchObject({ tools: ['Read', 'Grep'], denied: ['Write', 'Edit'] })
})
it('tells no limits from no tools', () => {
  expect(parseAgentFile(agent('a'), 'x')!.tools).toBeNull()
  expect(parseAgentFile(agent('a', 'tools: "*"\n'), 'x')!.tools).toBeNull()
  expect(parseAgentFile(agent('a', 'tools: []\n'), 'x')!.tools).toEqual([])
  expect(parseAgentFile(agent('a', 'tools:\n'), 'x')!.tools).toEqual([])
})
it('takes no file without a name or instructions', () => {
  for (const text of ['Just text', '---\nname: a\n---\n', '---\ndescription: a\n---\nDo it.', '---\nname: a\nDo it.']) expect(parseAgentFile(text, 'x')).toBeNull()
})
it('prefers the project’s own file, and skips folders that aren’t there', () => {
  write('project', 'r.md', agent('researcher', '', 'Ours.'))
  write('personal', 'researcher.md', agent('researcher', '', 'Mine.'))
  write('personal', 'other.md', agent('writer'))
  write('personal', 'notes.txt', agent('hidden'))
  const files = readAgentFiles([join(root, 'project'), join(root, 'missing'), join(root, 'personal')])
  expect(files.map((f) => [f.name, f.instructions])).toEqual([['researcher', 'Ours.'], ['writer', 'Do it.']])
})
it('is not stopped by a comment or an empty line in a list', () => {
  expect(parseAgentFile(agent('a', 'disallowedTools:\n  # never these\n\n  - Write\n'), 'x')).toMatchObject({ denied: ['Write'] })
})
it('reads the other files when one is broken, and names one that can’t be read', () => {
  write('p', 'good.md', agent('good'))
  write('p', 'locked.md', agent('locked'))
  chmodSync(join(root, 'p/locked.md'), 0)
  mkdirSync(join(root, 'p/folder.md'))
  symlinkSync(join(root, 'gone.md'), join(root, 'p/link.md'))
  const onProblem = vi.fn()
  expect(readAgentFiles([join(root, 'p')], onProblem).map((f) => f.name)).toEqual(['good'])
  expect(onProblem.mock.calls).toEqual([[join(root, 'p/locked.md'), expect.stringMatching(/EACCES/)]])
})
