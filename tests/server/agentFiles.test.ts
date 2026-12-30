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
it('takes no other text for an agent, but notices one that isn’t complete', () => {
  expect(parseAgentFile('Just text', '/p/r.md')).toBeNull()
  expect(parseAgentFile('---\nname: a\n---\n', '/p/r.md')).toMatchObject({ name: 'a', unclear: expect.stringMatching(/no instructions/) })
  for (const text of ['---\ndescription: a\n---\nDo it.', '---\nmodel: opus\nDo it.', '---\n- a\n---\nDo it.']) expect(parseAgentFile(text, '/p/r.md'), text).toMatchObject({ name: 'r', unclear: expect.any(String) })
})
it('never lets a looser file take the place of one that is written oddly', () => {
  write('mine', 'r.md', agent('r'))
  const odd = {
    bom: `\uFEFF${agent('r', 'tools: Read\n')}`, fence: agent('r', 'tools: Read\n').replaceAll('---', '--- '), cr: agent('r', 'tools: Read\n').replaceAll('\n', '\r'),
    space: '---\nname : r\ntools: [Read\n---\nDo it.', quoted: '---\n"name": r\ntools: [Read\n---\nDo it.', comment: '---\nname: r # me\ntools: [Read\n---\nDo it.',
  }
  for (const [name, text] of Object.entries(odd)) {
    write(name, 'other.md', text)
    const [first] = readAgentFiles([join(root, name), join(root, 'mine')]).filter((f) => f.name === 'r')
    expect(first!.path, name).toBe(join(root, name, 'other.md'))
    expect(first!.tools === null, name).toBe(false)
  }
})
it('prefers the project’s own file, and skips folders that aren’t there', () => {
  write('project', 'r.md', agent('researcher', '', 'Ours.'))
  write('personal', 'researcher.md', agent('researcher', '', 'Mine.'))
  write('personal', 'other.md', agent('writer'))
  write('personal', 'notes.txt', agent('hidden'))
  const files = readAgentFiles([join(root, 'project'), join(root, 'missing'), join(root, 'personal')])
  expect(files.map((f) => [f.name, f.instructions])).toEqual([['researcher', 'Ours.'], ['writer', 'Do it.'], ['researcher', 'Mine.']])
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
  expect(readAgentFiles([join(root, 'p')], onProblem).map((f) => [f.name, 'unclear' in f])).toEqual([['good', false], ['locked', true]])
  expect(onProblem.mock.calls).toEqual([[join(root, 'p/locked.md'), expect.stringMatching(/EACCES/)]])
})
it('reads limits however YAML lets them be written', () => {
  for (const line of ['tools : Read', '"tools": Read', 'tools: Read # only this', 'tools: >-\n  Read', '? tools\n: Read', 'tools: [Read]']) {
    expect(parseAgentFile(agent('a', `${line}\n`), 'x'), line).toMatchObject({ tools: ['Read'] })
    expect(parseAgentFile(agent('a', `${line}\n`), 'x'), line).not.toHaveProperty('unclear')
  }
  expect(parseAgentFile(agent('a', '"disallowedTools" : Write\n'), 'x')).toMatchObject({ denied: ['Write'] })
  expect(parseAgentFile(agent('a', 'tools: [Bash(git log, git diff), Read]\n'), 'x')).toMatchObject({ tools: ['Bash(git log, git diff)', 'Read'] })
})
it('never guesses a limit it can’t understand, and names the line', () => {
  for (const line of ['Tools: Read', 'allowed-tools: Read', 'disallowed_tools: Write', 'tools: { a: b }', 'tools: 5', 'tools: [Read, 5]', 'tools: *', 'tools: *none', 'tools: Read\ntools: Write', 'disallowedTools:', '<<: { tools: Read }', 'tools: [Read', 'tool: Read', 'disabled-tools: Write', 't\u043eols: Read', '\uff54ools: Read', '[tools]: Read', 'x: &k tools\n*k : 5']) {
    const file = parseAgentFile(agent('a', `${line}\n`), 'x')
    expect(file?.name, line).toBe('a')
    expect(file?.unclear, line).toMatch(/^Line [4-7]: /)
  }
})
