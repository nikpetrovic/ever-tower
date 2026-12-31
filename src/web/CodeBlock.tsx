import { useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { colour, copyOf, diffLines, languageOf, titleOf } from './code.ts'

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
  const pieces = useMemo(() => colour(code, language), [code, language])
  return pieces.map(({ text, kind }, i) => <span key={i} className={kind ? `code-${kind}` : undefined}>{show(text)}</span>)
}

/** Code in its colours. `show` puts hidden secrets back in as something to click. */
export function Code({ code, name, show }: { code: string; name: string; show: (text: string) => ReactNode }) {
  const language = languageOf(name, code)
  return <code>{language === 'diff' ? <Changes code={code} show={show} /> : <Coloured code={code} language={language} show={show} />}</code>
}

/** What stands above a block of code: its language, how much changed, and a button to copy it. */
export function CodeHead({ code, name, original }: { code: string; name: string; /** With the secrets. */ original: string }) {
  const language = languageOf(name, code)
  const kinds = language === 'diff' ? diffLines(code).map((l) => l.kind) : []
  const added = kinds.filter((k) => k === 'added').length
  const removed = kinds.filter((k) => k === 'removed').length
  return (
    <div className="code-head">
      <span>{titleOf(language)}</span>
      {language === 'diff' && <span role="img" aria-label={`${added} ${added === 1 ? 'line' : 'lines'} added, ${removed} removed`}><b className="count-added">+{added}</b> <b className="count-removed">−{removed}</b></span>}
      <Copy text={copyOf(original)} label={original === code ? 'Copy' : 'Copy with hidden text'} />
    </div>
  )
}
