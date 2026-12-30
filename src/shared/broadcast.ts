import { shorten } from './short.ts'
import { FOR_PHONE } from './signal.ts'
import type { Item, Outgoing } from './types.ts'

const FIRST_LINE: Record<NonNullable<Outgoing['audience']>, string> = {
  all: 'TO EVERYONE: please reply, even if this changes nothing for you.',
  affected: 'TO EVERYONE: reply only if this affects your work. Otherwise carry on and don’t reply.',
}

/** In a conversation with several agents, everyone gets a copy and answers separately. */
const sharedLine = (also: string) => `TO YOU AND ${also.toUpperCase()}: I wrote this to all of you. You don’t see each other’s answers, so write to each other if you need to.`

/** For the conversation that Signal is in. */
const PHONE_LINE = 'ON MY PHONE: I read your answer to this on my phone, so keep it short: the result first, in a few plain sentences, without tables or long lists. I will ask if I need more. If you need my approval, still say exactly what you will do and to what. This counts only for this answer. '
  + `When I give you work directly in your session instead, end the answer that says how it went with a line “${FOR_PHONE}” and, below it, a summary of a few plain sentences: what you did, the result, and what you need from me. Only that part is sent to my phone, so leave out anything private.`

const START_LENGTH = 120
/** How a message begins, for an agent who has to recognise it. */
export const startOf = (text: string): string => shorten(text, START_LENGTH)
const replacesLine = (start: string) => `NEW VERSION: this replaces my earlier message that began with “${start}”. Follow only this one. If you have already started on the old one, change your work to match.\n`

/** What is really sent: agents recognise an urgent message, and one to everyone, by its first lines. An introduction comes last. */
export const sentText = ({ text, urgent, audience, also, phone, replaces, due, intro }: Pick<Outgoing, 'urgent' | 'audience'> & { text: string; also?: string; phone?: boolean; replaces?: string; due?: string; intro?: string }): string =>
  [urgent && 'URGENT', audience && FIRST_LINE[audience], also && sharedLine(also), phone && PHONE_LINE, replaces && replacesLine(replaces), text, due && `\n${due}`, intro && `\n---\n${intro}`].filter((line) => line !== false && line !== undefined && line !== '').join('\n')

const REMOVED_LENGTH = 400

const quoted = (text: string) => shorten(text, REMOVED_LENGTH).split('\n').map((line) => `> ${line}`).join('\n')

/** What an agent gets when the user begins to edit a message it was sent. */
export const holdText = (text: string): string => [
  'WAIT: I am rewriting this message, which I sent you earlier from EverTower:',
  quoted(text),
  'Don’t act on it until the new version comes. If you have already started, pause that work where it is safe. No reply is needed.',
].join('\n\n')

/** What it gets when the user keeps the message as it was. */
export const resumeText = (text: string): string => [
  'I am not changing this message after all. It counts as I sent it:',
  quoted(text),
  'Go on with it. If it is already done, no reply is needed.',
].join('\n\n')

/** What an agent gets when the user removes a message it was sent. */
export const removalText = (text: string): string => [
  'I have removed this message, which I sent you earlier from EverTower:',
  quoted(text),
  'If you have not started on it, ignore it, also in the future. If you have already started, finish it. If you passed it on to another agent, tell them the same. No reply is needed.',
].join('\n\n')

/** Every agent gets its own copy, named after the message and the agent. */
const messageId = ({ id, outgoing, to }: Item): string | null =>
  outgoing && to?.type === 'person' && id.endsWith(`:${to.personId}`) ? id.slice(0, -to.personId.length - 1) : null

/** Shows a message to everyone once, in the place of its first copy. With "tagged" also one to several tagged agents. */
export function gather(items: Item[], { tagged = false } = {}): Item[] {
  const copies = Map.groupBy(items, messageId)
  return items.flatMap((item): Item[] => {
    const id = messageId(item)
    if (id === null) return [item]
    const own = copies.get(id)!
    if (!item.outgoing?.audience && (!tagged || own.length === 1)) return [item]
    return own[0] === item ? [{ ...item, id, copies: own }] : []
  })
}
