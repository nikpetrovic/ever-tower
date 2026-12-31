import { useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { copyOf, diffLines, languageOf } from './code.ts'
import { useHighlighter } from './useHighlighter.ts'

function Copy({ text, label }: { text: string; label: string }) {
  const [said, setSaid] = useState<string | null>(null)
  const say = (words: string) => {
    setSaid(words)
    setTimeout(() => setSaid(null), 2000)
  }
  return <button type="button" className="copy-code" onClick={() => navigator.clipboard.writeText(text).then(() => say('Copied'), () => say('Select the text to copy it'))}>{said ?? label}</button>
}

function Changes({ code, show }: { code: string; show: (text: string) => ReactNode }) {
  const lines = useMemo(() => diffLines(code), [code])
  return lines.map(({ text, kind }, i) => <span key={i} className={`diff-line diff-${kind}`}>{show(text)}</span>)
}

function Coloured({ code, language, show }: { code: string; language: string | null; show: (text: string) => ReactNode }) {
  const highlighter = useHighlighter(language !== null)
  const pieces = useMemo(() => highlighter?.colour(code, language) ?? [{ text: code, kind: null }], [highlighter, code, language])
  return pieces.map(({ text, kind }, i) => <span key={i} className={kind ? `code-${kind}` : undefined}>{show(text)}</span>)
}

/** Code in its colours. `show` puts hidden secrets back in as something to click. */
export function Code({ code, name, show }: { code: string; name: string; show: (text: string) => ReactNode }) {
  const language = languageOf(name, code)
  return <code>{language === 'diff' ? <Changes code={code} show={show} /> : <Coloured code={code} language={language} show={show} />}</code>
}

const TITLES: Readonly<Record<string, string>> = { diff: 'Changes', bash: 'Terminal', shell: 'Terminal' }

/** What stands above a block of code: its language, how much changed, and a button to copy it. */
export function CodeHead({ code, name, original }: { code: string; name: string; /** With the secrets. */ original: string }) {
  const language = languageOf(name, code)
  const highlighter = useHighlighter(false)
  const kinds = language === 'diff' ? diffLines(code).map((l) => l.kind) : []
  const added = kinds.filter((k) => k === 'added').length
  const removed = kinds.filter((k) => k === 'removed').length
  return (
    <div className="code-head">
      <span>{language && (TITLES[language] ?? highlighter?.nameOf(language))}</span>
      {language === 'diff' && <span role="img" aria-label={`${added} ${added === 1 ? 'line' : 'lines'} added, ${removed} removed`}><b className="count-added">+{added}</b> <b className="count-removed">−{removed}</b></span>}
      <Copy text={copyOf(original)} label={original === code ? 'Copy' : 'Copy with hidden text'} />
    </div>
  )
}
