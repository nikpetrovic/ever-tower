import { Fragment, memo, useContext, useState } from 'react'
import type { ReactNode } from 'react'
import { findSecrets } from '../shared/mask.ts'
import { parseRichText } from '../shared/richText.ts'
import type { Table, TextLine, TextPart } from '../shared/richText.ts'
import { neededIn, showsAllNeeded } from '../shared/needed.ts'
import { stepsIn } from '../shared/steps.ts'
import { wholeRest } from '../shared/rest.ts'
import { showsAllSteps, showsWholeTask } from '../shared/shown.ts'
import { splitTags } from '../shared/tags.ts'
import { tasksIn } from '../shared/tasks.ts'
import { Code, CodeHead } from './CodeBlock.tsx'
import { DirectoryContext } from './people.tsx'
import { NeededCard } from './NeededCard.tsx'
import { RestCard } from './RestCard.tsx'
import { TaskCard } from './TaskCard.tsx'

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

const secretOf = (piece: string, secrets: string[]) => (piece.length === 1 ? secrets[piece.charCodeAt(0) - FIRST_STAND_IN] : undefined)

/** Code with its secrets covered. */
const covered = (text: string, secrets: string[]) => text.split(STAND_IN).map((piece, i): ReactNode => {
  const secret = secretOf(piece, secrets)
  return secret === undefined ? piece : <Hidden key={`${i} ${secret}`} secret={secret} />
})
const uncovered = (text: string, secrets: string[]) => text.split(STAND_IN).map((piece) => secretOf(piece, secrets) ?? piece).join('')

function Part({ part, secrets, hasTargets = false }: { part: TextPart; secrets: string[]; /** Shows where every link leads. */ hasTargets?: boolean }) {
  const isCode = part.style.includes('code')
  const content = part.text.split(STAND_IN).map((piece, i): ReactNode => {
    const secret = secretOf(piece, secrets)
    if (secret === undefined) return !isCode && piece.includes('@') ? <WithTags key={i} text={piece} /> : piece
    return <Hidden key={`${i} ${secret}`} secret={secret} />
  })
  if (part.isTarget && (hasTargets || !part.style.includes('mark'))) return <span className="target">{content}</span>
  if (part.style.includes('mark')) return <span hidden>{content}</span>
  const code = isCode ? <code>{content}</code> : content
  const italic = part.style.includes('italic') ? <em>{code}</em> : code
  const styled = part.style.includes('bold') ? <b>{italic}</b> : italic
  return part.href ? <a href={part.href} target="_blank" rel="noopener noreferrer" title={part.href}>{styled}</a> : styled
}

/** From this length on a cell keeps enough room to be read in a narrow place. */
const LONG_CELL = 24
const isLong = (cell: TextPart[]) => cell.reduce((sum, p) => sum + p.text.length, 0) > LONG_CELL

/** Scrolls sideways where there is little room. */
function TableView({ table: { align, head, rows }, secrets, hasTargets }: { table: Table; secrets: string[]; hasTargets: boolean }) {
  const styleOf = (i: number) => (align[i] ? { textAlign: align[i] } : undefined)
  const show = (cell: TextPart[]) => cell.map((part, i) => <Part key={i} part={part} secrets={secrets} hasTargets={hasTargets} />)
  return (
    <div className="table" role="region" aria-label="Table" tabIndex={0}>
      <table>
        <thead><tr>{head.map((cell, i) => <th key={i} scope="col" style={styleOf(i)}>{show(cell)}</th>)}</tr></thead>
        <tbody>{rows.map((row, i) => <tr key={i}>{row.map((cell, j) => <td key={j} className={isLong(cell) ? 'long' : undefined} style={styleOf(j)}>{show(cell)}</td>)}</tr>)}</tbody>
      </table>
    </div>
  )
}

const nameOf = ({ kind, parts }: TextLine) => (kind === 'code' ? parts[0]!.text.replace(/^\s*(?:`+|~+)/, '').trim() : '')

/** What stands behind the signs at the start of a block of code. The name of a language says nothing, anything else has to be seen. */
function firstLineOf(line: TextLine, isExact: boolean): string | null {
  const name = nameOf(line)
  return name !== '' && (isExact || !/^[\w+#.-]{1,20}$/.test(name)) ? name : null
}

const codeOf = ({ parts }: TextLine) => parts.filter((p) => p.style.includes('code')).map((p) => p.text).join('')

const classOf = ({ kind, level, isQuote }: TextLine) => ['line', kind, level && `level-${level}`, isQuote && 'quoted'].filter(Boolean).join(' ')

interface LinesProps { text: string; secrets: string[]; isExact?: boolean; hasTargets?: boolean }
const Lines = ({ text, secrets, isExact = false, hasTargets = isExact }: LinesProps) => parseRichText(text).map((line, i) => (line.table ? <TableView key={i} table={line.table} secrets={secrets} hasTargets={hasTargets} /> : (
  <Block key={i} line={line} secrets={secrets} isExact={isExact} hasTargets={hasTargets}>
    <div className={classOf(line)} style={line.indent ? { marginLeft: `${line.indent * 0.55}em` } : undefined}>
      {line.kind === 'code' && !isExact && <CodeHead code={codeOf(line)} name={nameOf(line)} original={uncovered(codeOf(line), secrets)} />}
      {firstLineOf(line, isExact) !== null && <><Part part={{ text: firstLineOf(line, isExact)!, style: ['code'] }} secrets={secrets} />{'\n'}</>}
      {line.parts.map((part, j) => (line.kind === 'code' && part.style.includes('code')
        ? <Code key={j} code={part.text} name={nameOf(line)} show={(t) => covered(t, secrets)} />
        : <Part key={j} part={part} secrets={secrets} hasTargets={hasTargets} />))}
    </div>
  </Block>
)))

const STEP_SIGN = { done: '✓', now: '▸', open: '○' }

/** What agents write for EverTower is shown as what it means. Any other block of code stays as it is. */
function Block({ line, secrets, isExact, hasTargets, children }: { line: TextLine; secrets: string[]; isExact: boolean; hasTargets: boolean; children: ReactNode }) {
  if (line.kind !== 'code' || isExact) return children
  const text = line.parts.map((p) => p.text).join('')
  const [task] = tasksIn(text)
  if (task && showsWholeTask(text, task)) return <TaskCard task={task}>{(t) => <Lines text={t} secrets={secrets} hasTargets />}</TaskCard>
  const rest = wholeRest(text)
  if (rest) return <RestCard rest={rest}>{(t) => <Lines text={t} secrets={secrets} hasTargets />}</RestCard>
  const [needed] = neededIn(text)
  if (needed && showsAllNeeded(text, needed)) return <NeededCard needed={needed}>{(t) => <Lines text={t} secrets={secrets} hasTargets />}</NeededCard>
  const steps = stepsIn(text)
  if (steps && showsAllSteps(text, steps)) return <ul className="written-steps">{steps.map((s, i) => <li key={i} className={s.mark}><span aria-hidden="true">{STEP_SIGN[s.mark]}</span><div><Lines text={s.text} secrets={secrets} hasTargets={hasTargets} /></div></li>)}</ul>
  if (/^(?:md|markdown)$/i.test(nameOf(line))) {
    const document = codeOf(line)
    return <div className="document"><CodeHead code={document} name={nameOf(line)} original={uncovered(document, secrets)} /><Lines text={document} secrets={secrets} hasTargets={hasTargets} /></div>
  }
  return children
}

/**
 * Shows a message word for word. Formatting signs are hidden but stay in the text,
 * and likely secrets are covered until clicked.
 */
export const MessageText = memo(function MessageText({ text, isExact = false }: { text: string; /** For what the user approves: nothing is replaced by a card, and the first line of a block is shown. */ isExact?: boolean }) {
  const ranges = findSecrets(text)
  const secrets = ranges.map((r) => text.slice(r.start, r.end))
  const withStandIns = ranges.map((r, i) => text.slice(ranges[i - 1]?.end ?? 0, r.start) + String.fromCharCode(FIRST_STAND_IN + i)).join('') + text.slice(ranges.at(-1)?.end ?? 0)
  return (
    <div className="text">
      <Lines text={withStandIns} secrets={secrets} isExact={isExact} />
    </div>
  )
})
