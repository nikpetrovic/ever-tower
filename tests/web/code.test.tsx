// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { diffLines, languageOf } from '../../src/web/code.ts'
import { colour } from '../../src/web/highlighter.ts'
import { MessageText } from '../../src/web/MessageText.tsx'

afterEach(cleanup)

const textOf = (pieces: { text: string }[]) => pieces.map((p) => p.text).join('')
const kindOf = (code: string, language: string, text: string) => colour(code, language).find((p) => p.text === text)?.kind

describe('colour', () => {
  it('colours keywords, texts and comments of JavaScript and Java', () => {
    expect(kindOf('const a = "x" // why', 'js', 'const')).toBe('keyword')
    expect(kindOf('const a = "x" // why', 'js', '"x"')).toBe('string')
    expect(kindOf('const a = "x" // why', 'js', '// why')).toBe('comment')
    expect(kindOf('public class A {}', 'java', 'public')).toBe('keyword')
  })

  it.each([
    ['ts', 'if (a < b && c > d) return `x ${y} <b>&amp;</b>`\n\n'],
    ['tsx', '<Foo bar="1">{a && \'b\'}</Foo>'],
    ['bash', 'cat <<\'E\' > "a b"\n<x> & $HOME\nE\n'],
    ['json', '{"a": [1, null, "\\u00e9"]}'],
    ['nothing-known', '<b>&lt;'],
  ])('never changes the text (%s)', (language, code) => {
    expect(textOf(colour(code, language))).toBe(code)
  })

  it('colours commands, options and comments of a terminal', () => {
    const code = '# start it\ncd /tmp && npm run setup --force | grep -i "x y"\n'
    expect(kindOf(code, 'bash', '# start it')).toBe('comment')
    for (const command of ['cd', 'npm', 'grep']) expect(kindOf(code, 'bash', command)).toBe('command')
    for (const option of ['--force', '-i']) expect(kindOf(code, 'bash', option)).toBe('option')
    expect(kindOf(code, 'bash', '"x y"')).toBe('string')
    expect(textOf(colour(code, 'bash'))).toBe(code)
  })

  it('leaves very long code plain', () => {
    const code = 'const a = 1\n'.repeat(10_000)
    expect(colour(code, 'js')).toEqual([{ text: code, kind: null }])
  })
})

describe('languageOf', () => {
  it('takes the name behind the signs', () => {
    expect(languageOf('JavaScript', 'x')).toBe('javascript')
    expect(languageOf('src/web/App.tsx', 'x')).toBe('tsx')
    expect(languageOf('sh', 'ls')).toBe('bash')
    expect(languageOf('patch', '+a')).toBe('diff')
  })

  it('recognises diffs and commands without a name, and guesses nothing else', () => {
    expect(languageOf('', 'diff --git a/x b/x\n')).toBe('diff')
    expect(languageOf('', '@@ -1,2 +1,2 @@\n-a\n+b\n')).toBe('diff')
    expect(languageOf('', 'cd /tmp\n# then\nnpm start\n')).toBe('bash')
    expect(languageOf('', 'PORT=4000 npm start --verbose | grep -i "it is running"')).toBe('bash')
    expect(languageOf('', 'npm is a package manager.\nIt has many packages.')).toBeNull()
    expect(languageOf('', '- one\n+ two')).toBeNull()
    expect(languageOf('', '')).toBeNull()
  })
})

describe('diffLines', () => {
  const kinds = (text: string) => diffLines(text).map((l) => l.kind)

  it('tells added, removed and other lines apart', () => {
    expect(kinds('diff --git a/x b/x\nindex 1..2\n--- a/x\n+++ b/x\n@@ -1,2 +1,2 @@ f()\n same\n-old\n+new\n'))
      .toEqual(['file', 'file', 'file', 'file', 'place', 'same', 'removed', 'added'])
  })

  it('takes a removed line that starts with two dashes for a removed line', () => {
    expect(kinds('--- a/x.sql\n+++ b/x.sql\n@@ -1,2 +1,1 @@\n--- a comment\n-b\n+++ c\n')).toEqual(['file', 'file', 'place', 'removed', 'removed', 'added'])
  })

  it('works without places, and keeps the text', () => {
    const text = '-old\n+new\n\n same'
    expect(kinds(text)).toEqual(['removed', 'added', 'same', 'same'])
    expect(textOf(diffLines(text))).toBe(text)
  })
})

describe('code in a message', () => {
  it('shows what was added and removed, with the numbers', () => {
    const { container } = render(<MessageText text={'```diff\n-old\n+new\n+more\n```'} />)
    expect([...container.querySelectorAll('.diff-added')].map((e) => e.textContent)).toEqual(['+new\n', '+more\n'])
    expect(container.querySelector('.diff-removed')!.textContent).toBe('-old\n')
    expect(screen.getByLabelText('2 lines added, 1 removed')).toBeTruthy()
  })

  it('shows the code before its colours are loaded', async () => {
    vi.resetModules()
    const { MessageText: Fresh } = await import('../../src/web/MessageText.tsx')
    const { container } = render(<Fresh text={'```js\nconst a = 1\n```'} />)
    expect(container.querySelector('.line.code code')!.textContent).toBe('const a = 1\n')
    expect(container.querySelector('.code-keyword')).toBeNull()
    await waitFor(() => expect(container.querySelector('.code-keyword')).toBeTruthy())
    expect(container.querySelector('.line.code code')!.textContent).toBe('const a = 1\n')
  })

  it('names the language and copies the code', async () => {
    const user = userEvent.setup()
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    render(<MessageText text={'```js\nconst a = 1\n```'} />)
    expect(await screen.findByText('JavaScript')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(write).toHaveBeenCalledWith('const a = 1')
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeTruthy()
  })

  it('copies commands without the sign of the terminal', async () => {
    const user = userEvent.setup()
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    render(<MessageText text={'```console\n$ cd /tmp\n$ npm start\n```'} />)
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(write).toHaveBeenCalledWith('cd /tmp\nnpm start')
  })

  it('keeps secrets hidden in coloured code, and says when copying includes them', async () => {
    const secret = `ghp_${'a1B2'.repeat(9)}`
    const user = userEvent.setup()
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    const { container } = render(<MessageText text={`\`\`\`bash\nexport TOKEN="${secret}"\n\`\`\``} />)
    expect(container.innerHTML).not.toContain(secret)
    await user.click(screen.getByRole('button', { name: 'Copy with hidden text' }))
    expect(write).toHaveBeenCalledWith(`export TOKEN="${secret}"`)
  })

  it('adds nothing around a text that the user approves', async () => {
    const { container } = render(<MessageText isExact text={'```js\nconst a = 1\n```'} />)
    expect(screen.queryByRole('button')).toBeNull()
    await waitFor(() => expect(container.querySelector('.code-keyword')!.textContent).toBe('const'))
    expect(container.querySelector('.line.code')!.textContent).toContain('js\n')
  })
})
