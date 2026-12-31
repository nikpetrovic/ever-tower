export type CodeKind = 'keyword' | 'string' | 'number' | 'comment' | 'name' | 'type' | 'attribute' | 'command' | 'option'
export interface CodePiece { text: string; kind: CodeKind | null }
export interface DiffLine { text: string; kind: 'file' | 'place' | 'added' | 'removed' | 'same' }

const PROMPT = /^\$ /
const IS_DIFF = /^diff --git |^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@|^--- .+\n\+\+\+ /m
const IS_COMMAND = /^(?:\$ |#|(?:\w+=\S* +)*(?:sudo )?(?:cd|ls|mkdir|cp|mv|rm|cat|chmod|export|source|npm|npx|pnpm|yarn|node|git|gh|brew|docker|kubectl|python3?|pip3?|curl|claude|pi|copilot|signal-cli)(?: +(?:[-./~$"'\w@+:=,]+))*(?: *(?:&&|\|).*)?$)/
/** Words that make a line a sentence instead of a command. */
const IS_SENTENCE = /[.!?:,]$|\b(?:is|are|the|and|has|was|will)\b/
const isCommandLine = (line: string) => IS_COMMAND.test(line) && (/^(?:\$ |#)/.test(line) || !IS_SENTENCE.test(line.replace(/"[^"]*"|'[^']*'/g, '')))
const SHORT_NAMES: Record<string, string> = { sh: 'bash', zsh: 'bash', fish: 'bash', terminal: 'bash', patch: 'diff', toml: 'ini', env: 'ini', vue: 'xml', jsonl: 'json' }

/** The language of a block of code: from its name, or what it clearly is. Null means that nobody knows. */
export function languageOf(name: string, code: string): string | null {
  const [first = ''] = name.trim().split(/[\s{]/)
  const short = first.toLowerCase().split('.').at(-1)!
  if (['shell', 'console', 'shellsession'].includes(short)) return code.split('\n').some((l) => PROMPT.test(l)) ? 'shell' : 'bash'
  if (short !== '') return SHORT_NAMES[short] ?? short
  if (IS_DIFF.test(code)) return 'diff'
  const lines = code.split('\n').map((l) => l.trim()).filter(Boolean)
  if (!lines.some((l) => !l.startsWith('#')) || !lines.every(isCommandLine)) return null
  return lines.some((l) => PROMPT.test(l)) ? 'shell' : 'bash'
}

/** What to put on the clipboard: commands without the sign of the terminal in front of them. */
export function copyOf(code: string): string {
  const lines = code.replace(/\n$/, '').split('\n')
  return (lines.every((l) => l === '' || PROMPT.test(l)) ? lines.map((l) => l.replace(PROMPT, '')) : lines).join('\n')
}

/** The lines of a diff. How many lines a place has is counted, so that a removed "-- x" isn't taken for the name of a file. */
export function diffLines(text: string): DiffLine[] {
  const lines = text.split(/(?<=\n)/)
  let before = 0
  let after = 0
  return lines.map((line, i): DiffLine => {
    const place = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/.exec(line)
    if (place) {
      before = Number(place[1] ?? 1)
      after = Number(place[2] ?? 1)
      return { text: line, kind: 'place' }
    }
    const isInside = before > 0 || after > 0
    const isName = (line.startsWith('--- ') && lines[i + 1]?.startsWith('+++ ')) || (line.startsWith('+++ ') && lines[i - 1]?.startsWith('--- '))
    if (!isInside && (isName || /^(?:diff --git |index |new file|deleted file|old mode|new mode|similarity |rename |Binary files )/.test(line))) return { text: line, kind: 'file' }
    if (line.startsWith('@@')) return { text: line, kind: 'place' }
    if (line.startsWith('+')) { after--; return { text: line, kind: 'added' } }
    if (line.startsWith('-')) { before--; return { text: line, kind: 'removed' } }
    if (!line.startsWith('\\')) { before--; after-- }
    return { text: line, kind: 'same' }
  })
}
