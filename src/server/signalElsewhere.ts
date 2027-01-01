import { shorten, shortText } from '../shared/short.ts'
import { summaryIn } from '../shared/signal.ts'
import type { Item } from '../shared/types.ts'

const QUOTE_LENGTH = 200

/** Whether a message is for the user, and not settled yet. What agents say to each other stays on the page. */
export const isForUser = ({ from, to, forYou, aside, reactsTo }: Item): boolean =>
  from.type === 'person' && to?.type === 'you' && forYou !== 'done' && forYou !== 'replaced' && !aside && !reactsTo

/** What the phone gets of a message from another conversation. A question comes whole, because nobody should say yes to a part of it. */
export function elsewhereText(item: Item, name: string, plain: (text: string) => string, /** Said only when a plain answer would go to someone else. */ needsReply: boolean): { text: string; isWhole: boolean } {
  const summary = summaryIn(item.text)
  const short = summary ?? (item.forYou === 'open' ? null : shortText(item))
  const notes = [short !== null && summary === null && 'There is more in EverTower.', needsReply && `Reply to this message to answer ${name}.`].filter((n) => n !== false)
  return { text: `${name}: ${plain(short ?? item.text)}${notes.length > 0 ? `\n\n(${notes.join(' ')})` : ''}`, isWhole: short === null }
}

/** Reminds the agent of what the phone showed, which was only a part of its message. */
export const quoteOfShown = (text: string): string =>
  `> ${shorten(text.slice(text.indexOf(': ') + 2).replace(/\n\n\([^()]*\)$/, ''), QUOTE_LENGTH).replace(/\s+/g, ' ').trim()}\n\n`
