import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { piFolderName } from '../../src/server/pi.ts'
import { createPiModels, createSuggester, runQuietly } from '../../src/server/suggest.ts'
import type { AskTool } from '../../src/server/suggest.ts'
import { closing } from '../items.ts'

const asks = (text: string, o = {}) => closing('news-liaison', text, { forYou: 'open', ...o })
const GPT = { provider: 'openai', model: 'gpt-x' }
const setUp = (answer: string | null = 'Use blue, as you suggest.') => {
  const ask = vi.fn<AskTool>(async () => answer)
  return { ask, suggest: createSuggester({ ask, piModelOf: (id) => (id === 'known' ? GPT : null) }) }
}

describe('who writes a suggestion', () => {
  it('is Claude Code for its own agents, without tools and without a saved session', async () => {
    const { ask, suggest } = setUp()
    expect(await suggest(asks('Which colour? I would take blue.'), 'claude')).toBe('Use blue, as you suggest.')
    const [program, args, input] = ask.mock.calls[0]!
    expect(program).toBe('claude')
    expect(args).toEqual(expect.arrayContaining(['-p', '--safe-mode', '--strict-mcp-config', '--no-session-persistence']))
    expect(args[args.indexOf('--tools') + 1]).toBe('')
    expect(input).toContain('Which colour?')
    // Other programs can read a command line.
    expect(args.join(' ')).not.toContain('colour')
  })
  it('is pi for agents in pi, with the model of their session', async () => {
    const { ask, suggest } = setUp()
    await suggest(asks('Which colour?', { sessionId: 'known' }), 'pi')
    const [program, args] = ask.mock.calls[0]!
    expect(program).toBe('pi')
    expect(args).toEqual(expect.arrayContaining(['-p', '--no-session', '--no-tools', '--no-extensions', '--no-skills', '--no-context-files', '--no-mcp', '--no-approve']))
    expect(args[args.indexOf('--provider') + 1]).toBe('openai')
    expect(args[args.indexOf('--model') + 1]).toBe('gpt-x')
  })
  it('is nobody for Copilot, and for pi when the model isn’t known: fixed rules leave the text here', async () => {
    const { ask, suggest } = setUp()
    expect(await suggest(asks('Shall I start?'), 'copilot')).toBe('Yes, go ahead.')
    expect(await suggest(asks('Shall I start?', { sessionId: 'other' }), 'pi')).toBe('Yes, go ahead.')
    expect(await suggest(asks('Shall I start?', { sessionId: undefined }), 'pi')).toBe('Yes, go ahead.')
    expect(await suggest(asks('Which colour?'), 'copilot')).toBeNull()
    expect(ask).not.toHaveBeenCalled()
  })
  it('falls back to fixed rules when the tool fails', async () => {
    expect(await setUp(null).suggest(asks('Shall I start?'), 'claude')).toBe('Yes, go ahead.')
    expect(await setUp(null).suggest(asks('Shall I start? Can I use blue?'), 'claude')).toBe('Yes to all.')
    expect(await setUp(null).suggest(asks('Which colour?'), 'claude')).toBeNull()
  })
})

describe('what is asked', () => {
  it('has no passwords or keys', async () => {
    const { ask, suggest } = setUp()
    await suggest(asks('I set password=hunter2secret for the test.\n\nOne.\n\nTwo.\n\nWhich colour?'), 'claude')
    expect(ask.mock.calls[0]![2]).not.toContain('hunter2secret')
    expect(ask.mock.calls[0]![2]).toContain('password=[hidden]')
  })
  it('is only the end of a long message, and a secret is never cut in half', async () => {
    const { ask, suggest } = setUp()
    await suggest(asks(`START ${'word '.repeat(2000)} token=abcdefgh12345678 ${'x '.repeat(990)}Which colour?`), 'claude')
    const input = ask.mock.calls[0]![2]
    expect(input.length).toBeLessThan(2500)
    expect(input).not.toContain('START')
    expect(input).not.toContain('5678')
    expect(input).toContain('Which colour?')
  })
  it('is nothing at all when the agent wants a password', async () => {
    const { ask, suggest } = setUp()
    expect(await suggest(asks('What is the password of the test account?'), 'claude')).toBeNull()
    expect(await suggest(asks('Can you give me the API key?'), 'claude')).toBeNull()
    expect(await suggest(asks('I need the database password to continue. Can you send it?'), 'claude')).toBeNull()
    expect(ask).not.toHaveBeenCalled()
  })
  it('is asked once per question, also by two pages at the same time, and again when a note changes', async () => {
    const { ask, suggest } = setUp()
    const question = asks('Which colour?')
    await Promise.all([suggest(question, 'claude'), suggest(question, 'claude')])
    await suggest(question, 'claude')
    expect(ask).toHaveBeenCalledTimes(1)
    await suggest({ ...question, text: 'Which size?' }, 'claude')
    expect(ask).toHaveBeenCalledTimes(2)
  })
})

describe('what comes back', () => {
  it.each([
    ['quotes around it', '"Use blue."\n', 'Use blue.'],
    ['tags, which would choose other receivers', 'Ask @all and @Nora L News.', 'Ask all and Nora L News.'],
    ['several lines', 'Use blue.\n\nIt fits best.', 'Use blue. It fits best.'],
  ])('is cleaned of %s', async (_, answer, expected) => {
    expect(await setUp(answer).suggest(asks('Which colour?'), 'claude')).toBe(expected)
  })
  it.each([['nothing', '  \n'], ['far too much', 'word '.repeat(100)], ['a key', 'Use sk-abcdefghijklmnopqrstuvwx'], ['a hidden part', 'Use [hidden].']])('isn’t used when it is %s', async (_, answer) => {
    expect(await setUp(answer).suggest(asks('Which colour?'), 'claude')).toBeNull()
  })
})

describe('on this computer', () => {
  let root: string
  beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'suggest-')) })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('finds the model a pi session used last', () => {
    const dir = join(root, 'agent/sessions', piFolderName('/work/news'))
    mkdirSync(dir, { recursive: true })
    const lines = [{ type: 'session' }, { type: 'model_change', provider: 'openai', modelId: 'old' }, { type: 'message', message: { role: 'assistant', provider: 'mistral', model: 'large' } }, { type: 'message', message: { role: 'user' } }]
    writeFileSync(join(dir, '2026_s1.jsonl'), `${lines.map((l) => JSON.stringify(l)).join('\n')}\n{"broken`)
    writeFileSync(join(dir, '2026_s2.jsonl'), `${JSON.stringify({ type: 'model_change', provider: 'openai', modelId: '--evil' })}\n`)
    const modelOf = createPiModels(root)
    expect(modelOf('s1')).toEqual({ provider: 'mistral', model: 'large' })
    expect(modelOf('s2')).toBeNull()
    expect(modelOf('nobody')).toBeNull()
    expect(createPiModels(join(root, 'missing'))('s1')).toBeNull()
  })
  it('runs a program with the text as input, and gives up on errors and after a while', async () => {
    const run = runQuietly(1500)
    expect(await run('cat', [], 'hello')).toBe('hello')
    expect(await run('false', [], 'hello')).toBeNull()
    expect(await run('no-such-program', [], 'hello')).toBeNull()
    expect(await runQuietly(100)('sleep', ['5'], '')).toBeNull()
  })
})
