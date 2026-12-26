import { Fragment, memo, useContext, useState } from 'react'
import type { ReactNode } from 'react'
import { findSecrets } from '../shared/mask.ts'
import { parseRichText } from '../shared/richText.ts'
import type { TextPart } from '../shared/richText.ts'
import { splitTags } from '../shared/tags.ts'
import { DirectoryContext } from './people.tsx'

function Hidden({ secret }: { secret: string }) {
  const [open, setOpen] = useState(false)
  if (open) return <>{secret}</>
  return <button type="button" className="hidden-text" aria-label="Show hidden text" onClick={() => setOpen(true)}>••••••••</button>
}

/** Tagged agents are links to their profile. */
function WithTags({ text }: { text: string }) {
  const { everyone, openPerson } = useContext(DirectoryContext)
  return splitTags(text, everyone).map(({ text: piece, tag }, i) => {
    if (!tag) return <Fragment key={i}>{piece}</Fragment>
    if (tag === 'all') return <b key={i} className="tagged">{piece}</b>
    return <button key={i} type="button" className="tagged" title="Open profile" onClick={() => openPerson(tag.id)}>{piece}</button>
  })
}

/** Stand-ins for secrets while the text is styled, from a range that Unicode leaves unused. */
const FIRST_STAND_IN = 0xe000
const STAND_IN = /([\ue000-\uf8ff])/

function Part({ part, secrets }: { part: TextPart; secrets: string[] }) {
  const isCode = part.style.includes('code')
  const content = part.text.split(STAND_IN).map((piece, i): ReactNode => {
    const secret = piece.length === 1 ? secrets[piece.charCodeAt(0) - FIRST_STAND_IN] : undefined
    if (secret === undefined) return !isCode && piece.includes('@') ? <WithTags key={i} text={piece} /> : piece
    return <Hidden key={`${i} ${secret}`} secret={secret} />
  })
  if (part.style.includes('mark')) return <span hidden>{content}</span>
  const styled = isCode ? <code>{content}</code> : content
  return part.style.includes('bold') ? <b>{styled}</b> : styled
}

/**
 * Shows a message word for word. Formatting signs are hidden but stay in the text,
 * and likely secrets are covered until clicked.
 */
export const MessageText = memo(function MessageText({ text }: { text: string }) {
  const ranges = findSecrets(text)
  const secrets = ranges.map((r) => text.slice(r.start, r.end))
  const covered = ranges.map((r, i) => text.slice(ranges[i - 1]?.end ?? 0, r.start) + String.fromCharCode(FIRST_STAND_IN + i)).join('') + text.slice(ranges.at(-1)?.end ?? 0)
  return (
    <div className="text">
      {parseRichText(covered).map((line, i) => (
        <div key={i} className={`line ${line.kind}`} style={line.indent ? { marginLeft: `${line.indent * 0.55}em` } : undefined}>
          {line.parts.map((part, j) => <Part key={j} part={part} secrets={secrets} />)}
        </div>
      ))}
    </div>
  )
})
