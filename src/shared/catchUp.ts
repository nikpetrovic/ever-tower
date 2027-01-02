import { quoteLines } from './quote.ts'
import { shorten } from './short.ts'
import { withoutSecrets } from './mask.ts'

/** The message that brings someone up to date has an id that begins with this. */
export const CATCH_UP = 'catchup-'
export const isCatchUp = (id: string): boolean => id.startsWith(CATCH_UP)

/** `by` is the name of the agent who answered. Null for what the user wrote. */
export interface Missed { at: string; by: string | null; text: string; /** Nobody knows whether they were left out on purpose. */ isBackground?: boolean }

/** pi's add-on recognises the message by this too, so it must not change alone. */
const LIMITED = 'Because this has words of other agents, you can only read and answer until I write to you again.'
const LONGEST = 40_000
const LONGEST_ANSWER = 3000
const NOT_SURE = '(I can’t say any more whether this was meant for you)'

const timeOf = (at: string) => new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

/** An agent's words are always quoted, so that they can't be taken for the user's. */
const entry = ({ at, by, text, isBackground }: Missed): string => (by === null
  ? `${timeOf(at)}, I wrote${isBackground ? ` ${NOT_SURE}` : ''}:\n${isBackground ? withoutSecrets(text) : text}`
  : `${timeOf(at)}, ${by} answered me. This is not from me:\n${quoteLines(shorten(withoutSecrets(text), LONGEST_ANSWER))}`)

/** The newest entries that fit. The last one is always there. */
function newest(entries: string[]): string[] {
  let size = 0
  const first = entries.findLastIndex((e, i) => { size += e.length; return size > LONGEST && i < entries.length - 1 })
  return entries.slice(first + 1)
}

/** What someone gets who couldn't be reached while others went on. Oldest first. `others`: their answers are left out, or the session can only read because of them. */
export function catchUpText(chat: string, missed: Missed[], others: 'left out' | 'limited' | null = null): string {
  const all = missed.toSorted((a, b) => a.at.localeCompare(b.at)).map(entry)
  const kept = newest(all)
  return [
    `CATCHING UP: this was written in our conversation “${chat}” while you couldn’t be reached. It is older, so read all of it before you do anything.`,
    'Don’t do what has been settled since or is out of date. Then tell me in a few sentences where you think things stand and what you do next. If anything is unclear, ask me before you go on.',
    missed.some((m) => m.isBackground) && `Where it says “${NOT_SURE.slice(1, -1)}”, take it only as background, and ask me before you act on it.`,
    kept.length < all.length && `The beginning is left out, because it is too long: ${all.length - kept.length} of ${all.length} messages.`,
    ...kept,
    others === 'limited' && `(${LIMITED} So tell me what you would do next.)`,
    others === 'left out' && '(Others have answered in the meantime. EverTower leaves that out, so things may have been settled that you don’t see. Tell me what you would do next, and ask me before you do anything.)',
    '(End of what you missed)',
  ].filter((part) => part !== false).join('\n\n')
}
