import { isChat } from './chat.ts'
import type { Conversation, Item } from './types.ts'

/** Signal is a member of a conversation, like an agent, but it is the user's own phone. */
export const SIGNAL = 'signal'
export const SIGNAL_NAME = 'Signal'

export const hasSignal = (c: Pick<Conversation, 'id' | 'members'>): boolean => isChat(c) && c.members.includes(SIGNAL)
/** Nobody but the user's phone is in it. */
export const isOnlySignal = (c: Pick<Conversation, 'id' | 'members'>): boolean => hasSignal(c) && c.members.length === 1

/** Items about Signal itself, and messages from the phone to agents. */
const ITEM = 'signal:'
const TO_AGENTS = 'signal-'
export const signalItemId = (key: string): string => `${ITEM}${key}`
export const isSignalItem = ({ id }: Pick<Item, 'id'>): boolean => id.startsWith(ITEM)
export const phoneMessageId = (sentAt: number): string => `${TO_AGENTS}${sentAt}`
export const isFromPhone = (id: string): boolean => id.startsWith(TO_AGENTS)

const bytes = (text: string): number => new TextEncoder().encode(text).length

/** The longest beginning that fits, ended at a paragraph, a line or a word when there is one in its second half. */
function firstPart(text: string, limit: number): string {
  let end = 0
  let size = 0
  for (const sign of text) {
    size += bytes(sign)
    if (size > limit) break
    end += sign.length
  }
  if (end === text.length) return text
  const part = text.slice(0, end)
  const cut = ['\n\n', '\n', ' '].map((mark) => part.lastIndexOf(mark)).find((at) => at > end / 2)
  return cut === undefined ? part : part.slice(0, cut)
}

/** Signal shows only the beginning of a long message. The user has to see all of it, so it is sent in parts. */
export function inParts(text: string, limit = 1800): string[] {
  const parts: string[] = []
  for (let rest = text.trim(); rest !== ''; rest = rest.slice(parts.at(-1)!.length).trim()) parts.push(firstPart(rest, limit))
  return parts.length < 2 ? parts : parts.map((part, i) => `(${i + 1}/${parts.length}) ${part}`)
}

export type Addressed<T> = { to: T[] } | { unknown: string }

/** Who a message from the phone is for, by the names at its beginning. A first name is enough when only one member has it. */
export function addressedAt<T extends { name: string }>(text: string, members: T[]): Addressed<T> {
  const longestFirst = members.toSorted((a, b) => b.name.length - a.name.length)
  const ends = (rest: string, length: number) => !/^[\p{L}\p{N}]/u.test(rest.slice(length))
  const found: T[] = []
  let rest = text.trimStart()
  while (rest.startsWith('@')) {
    const words = rest.slice(1)
    const word = /^[\p{L}\p{N}._-]*/u.exec(words)![0].replace(/[._-]+$/, '')
    if (word.toLowerCase() === 'all') return { to: members }
    const whole = longestFirst.find(({ name }) => words.toLowerCase().startsWith(name.toLowerCase()) && ends(words, name.length))
    const byFirstName = members.filter(({ name }) => name.split(' ')[0]!.toLowerCase() === word.toLowerCase())
    const person = whole ?? (byFirstName.length === 1 ? byFirstName[0] : undefined)
    if (!person) return { unknown: `@${word}` }
    if (!found.includes(person)) found.push(person)
    rest = words.slice(whole ? whole.name.length : word.length).replace(/^[\s,:;]+/, '')
  }
  return { to: found.length > 0 ? found : members }
}

export type PhoneCommand<T> = { type: 'talk'; to: T[] } | { type: 'back' } | { type: 'who' } | { type: 'unclear'; names: string[] }

const TALK = /^(?:please,? )?(?:(?:can|could|may) i |i (?:want|need) to |i(?:['’]d| would) like to |let me )?(?:talk|speak|chat) (?:to|with) (.+?)(?:,? (?:now|please))*$/i
const BACK = /^(?:back|(?:go )?back to (?:the |my )?(?:previous|last|earlier) (?:conversation|chat))$/i
const WHO = /^who(?: is|['’]s) (?:here|online)$/i
/** “Talk to me” is said to an agent. */
const NOBODY = /^(?:me|you|us|him|her|it|them)$/i

/** What the phone asks EverTower itself. Only when the whole message says so: everything else is for the agents. */
export function phoneCommand<T extends { name: string }>(text: string, people: T[]): PhoneCommand<T> | null {
  const said = text.trim().replace(/[.!?]+$/, '')
  if (BACK.test(said)) return { type: 'back' }
  if (WHO.test(said)) return { type: 'who' }
  const names = TALK.exec(said)?.[1]?.split(/\s*(?:,|&|\band\b)\s*/i).map((n) => n.replace(/^@/, '')).filter((n) => n !== '') ?? []
  const found = names.map((name) => {
    const isSame = (other: string) => other.toLowerCase() === name.toLowerCase()
    const whole = people.filter((p) => isSame(p.name))
    const fitting = whole.length > 0 ? whole : people.filter((p) => isSame(p.name.split(' ')[0]!))
    return { name, isName: fitting.length > 0 || /^\p{Lu}/u.test(name), person: fitting.length === 1 ? fitting[0] : undefined }
  })
  const unclear = found.filter((f) => !f.person).map((f) => f.name)
  // “Talk to Nora and confirm” is work for an agent.
  if (names.length === 0 || found.some((f) => !f.isName) || unclear.some((n) => /\s/.test(n) || NOBODY.test(n))) return null
  if (unclear.length > 0) return { type: 'unclear', names: unclear }
  return { type: 'talk', to: [...new Set(found.flatMap((f) => f.person ?? []))] }
}

/** Agents begin the part of an answer that goes to the phone with this. */
export const FOR_PHONE = 'FOR MY PHONE:'
const SUMMARY = new RegExp(`^[*_# ]*${FOR_PHONE}[*_]*`, 'gm')

/** The part of an agent's answer that it wrote for the phone. Examples in code don't count. */
export function summaryIn(text: string): string | null {
  const last = [...text.replace(/```[\s\S]*?```/g, (code) => ' '.repeat(code.length)).matchAll(SUMMARY)].at(-1)
  return (last && text.slice(last.index + last[0].length).trim()) || null
}
