import hljs from 'highlight.js/lib/core'
import bash from 'highlight.js/lib/languages/bash'
import c from 'highlight.js/lib/languages/c'
import cpp from 'highlight.js/lib/languages/cpp'
import csharp from 'highlight.js/lib/languages/csharp'
import css from 'highlight.js/lib/languages/css'
import dart from 'highlight.js/lib/languages/dart'
import dockerfile from 'highlight.js/lib/languages/dockerfile'
import go from 'highlight.js/lib/languages/go'
import ini from 'highlight.js/lib/languages/ini'
import java from 'highlight.js/lib/languages/java'
import javascript from 'highlight.js/lib/languages/javascript'
import json from 'highlight.js/lib/languages/json'
import kotlin from 'highlight.js/lib/languages/kotlin'
import markdown from 'highlight.js/lib/languages/markdown'
import php from 'highlight.js/lib/languages/php'
import python from 'highlight.js/lib/languages/python'
import ruby from 'highlight.js/lib/languages/ruby'
import rust from 'highlight.js/lib/languages/rust'
import scss from 'highlight.js/lib/languages/scss'
import shell from 'highlight.js/lib/languages/shell'
import sql from 'highlight.js/lib/languages/sql'
import swift from 'highlight.js/lib/languages/swift'
import typescript from 'highlight.js/lib/languages/typescript'
import xml from 'highlight.js/lib/languages/xml'
import yaml from 'highlight.js/lib/languages/yaml'

const LANGUAGES = { bash, c, cpp, csharp, css, dart, dockerfile, go, ini, java, javascript, json, kotlin, markdown, php, python, ruby, rust, scss, shell, sql, swift, typescript, xml, yaml }
for (const [name, language] of Object.entries(LANGUAGES)) hljs.registerLanguage(name, language)

export type CodeKind = 'keyword' | 'string' | 'number' | 'comment' | 'name' | 'type' | 'attribute' | 'command' | 'option'
export interface CodePiece { text: string; kind: CodeKind | null }
export interface DiffLine { text: string; kind: 'file' | 'place' | 'added' | 'removed' | 'same' }

/** Above this, colouring would slow the page down. */
const MOST_CHARACTERS = 50_000

const KINDS: Record<string, CodeKind> = {
  keyword: 'keyword', literal: 'keyword', 'selector-tag': 'keyword', built_in: 'type', type: 'type', class: 'type',
  string: 'string', regexp: 'string', symbol: 'string', char: 'string', link: 'string', number: 'number',
  comment: 'comment', quote: 'comment', doctag: 'comment', meta: 'comment',
  title: 'name', section: 'name', name: 'name', 'selector-class': 'name', 'selector-id': 'name',
  attr: 'attribute', attribute: 'attribute', property: 'attribute', variable: 'attribute', 'template-variable': 'attribute',
}
const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#x27;': "'" }
const plain = (text: string) => text.replace(/&(?:amp|lt|gt|quot|#x27);/g, (e) => ENTITIES[e]!)

/** highlight.js answers with HTML. It is taken apart here, so that no HTML from a message ever gets into the page. */
function piecesOf(html: string): CodePiece[] {
  const open: (CodeKind | null)[] = []
  return html.split(/(<span class="[^"]*">|<\/span>)/).flatMap((piece): CodePiece[] => {
    if (piece === '</span>') { open.pop(); return [] }
    const name = /^<span class="(?:hljs-)?([\w-]+)/.exec(piece)?.[1]
    // A part inside another one, such as a value inside a text, keeps the colour around it if it has none.
    if (name) { open.push(name === 'subst' ? null : KINDS[name.replace(/_$/, '')] ?? open.at(-1) ?? null); return [] }
    return piece === '' ? [] : [{ text: plain(piece), kind: open.at(-1) ?? null }]
  })
}

const SHELL_PART = /(\n|&&|\|\|?|;|\$\()|(\s+)|([^\s;|&]+|&)/g

/** highlight.js knows only what is built into the terminal. Here every command and option gets its colour. */
function withCommands(pieces: CodePiece[]): CodePiece[] {
  let isStart = true
  return pieces.flatMap(({ text, kind }): CodePiece[] => {
    if (kind === 'type' && isStart) { isStart = false; return [{ text, kind: 'command' }] }
    if (kind === 'attribute' && text.startsWith('-')) return [{ text, kind: 'option' }]
    if (kind !== null) {
      // After a keyword such as "then" comes a command, and a comment ends where a new line begins.
      if (kind !== 'comment') isStart = kind === 'keyword'
      return [{ text, kind }]
    }
    return [...text.matchAll(SHELL_PART)].map(([part, separator, space]): CodePiece => {
      if (separator) isStart = true
      if (separator || space) {
        if (part.includes('\n')) isStart = true
        return { text: part, kind: null }
      }
      if (/^--?[A-Za-z]/.test(part)) return { text: part, kind: 'option' }
      const isCommand = isStart && /^[\w./~-]+$/.test(part)
      // NAME=value may stand before a command.
      if (!/^\w+=/.test(part)) isStart = false
      return { text: part, kind: isCommand ? 'command' : null }
    })
  })
}

/** The pieces of some code with their kinds. Together they are always exactly the original text. */
export function colour(code: string, language: string | null): CodePiece[] {
  const asIs: CodePiece[] = [{ text: code, kind: null }]
  if (!language || code.length > MOST_CHARACTERS || !hljs.getLanguage(language)) return asIs
  const pieces = piecesOf(hljs.highlight(code, { language, ignoreIllegals: true }).value)
  const result = language === 'bash' ? withCommands(pieces) : pieces
  return result.map((p) => p.text).join('') === code ? result : asIs
}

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

/** The name to show, or null for a language that nobody knows. */
export function titleOf(language: string | null): string | null {
  if (language === 'diff') return 'Changes'
  if (language === 'bash' || language === 'shell') return 'Terminal'
  return (language && hljs.getLanguage(language)?.name?.split(',')[0]) ?? null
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
