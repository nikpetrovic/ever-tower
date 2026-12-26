import { safeAsksOf, shorten, shortText } from './short.ts'
import type { Item, Person } from './types.ts'

/** A tag that is being typed: where its "@" is, and what follows up to the cursor. */
export interface TypedTag { start: number; query: string }

const LONGEST_QUERY = 40
const QUOTE_LENGTH = 80
const TAG_MARK = /(?<![\p{L}\p{N}._-])@/gu

/** An "@" only starts a tag at the beginning of a word, so e-mail addresses don't. */
export function findTag(text: string, caret: number): TypedTag | null {
  const match = /(?:^|[\s(])@([^@\n]*)$/.exec(text.slice(0, caret))
  const query = match?.[1]
  if (query === undefined || query.length > LONGEST_QUERY) return null
  return { start: caret - query.length - 1, query }
}

/** People with a word in their name, repo or role that begins like the query. */
export function matchPeople(people: Person[], query: string): Person[] {
  const wanted = query.toLowerCase()
  return people.filter((p) => [p.name, p.repo.replaceAll('-', ' '), p.role, p.assignment?.topic ?? ''].some((words) => ` ${words.toLowerCase()}`.includes(` ${wanted}`)))
}

export function insertTag(text: string, tag: TypedTag, name: string): { text: string; caret: number } {
  const before = `${text.slice(0, tag.start)}@${name}`
  const after = text.slice(tag.start + 1 + tag.query.length)
  const space = /^\s/.test(after) ? '' : ' '
  return { text: before + space + after, caret: (before + space).length }
}

/** Everyone whose whole name follows an "@" in the text. */
export function taggedPeople(text: string, people: Person[]): Person[] {
  const longestFirst = people.toSorted((a, b) => b.name.length - a.name.length)
  const tagged = [...text.matchAll(TAG_MARK)].map(({ index }) => longestFirst.find(({ name }) => {
    const end = index + 1 + name.length
    return text.startsWith(name, index + 1) && !/^[\p{L}\p{N}]/u.test(text.slice(end))
  }))
  return people.filter((p) => tagged.includes(p))
}

export interface TagPiece { text: string; /** Set for a tag: the person, or everyone. */ tag?: Person | 'all' }

/** Cuts a text at its tags. All pieces together are always exactly the original text. */
export function splitTags(text: string, people: Person[]): TagPiece[] {
  const pieces: TagPiece[] = []
  let done = 0
  for (const { index } of text.matchAll(TAG_MARK)) {
    const rest = text.slice(index)
    const person = taggedPeople(rest, people).filter((p) => rest.startsWith(p.name, 1)).toSorted((a, b) => b.name.length - a.name.length)[0]
    const tag = person ?? (tagsEveryone(rest.slice(0, 5)) ? 'all' : null)
    if (!tag || index < done) continue
    const end = index + 1 + (tag === 'all' ? tag : tag.name).length
    pieces.push({ text: text.slice(done, index) }, { text: text.slice(index, end), tag })
    done = end
  }
  return [...pieces, { text: text.slice(done) }].filter((p) => p.text !== '')
}

const EVERYONE = /(?<![\p{L}\p{N}._-])@all(?![\p{L}\p{N}_-])/iu
export const tagsEveryone = (text: string): boolean => EVERYONE.test(text)
export const withoutEveryone = (text: string): string => text.replace(EVERYONE, '').trim()

/** The first tag that is neither a person nor everyone: most likely a mistyped name. */
export function unknownTag(text: string, people: Person[]): string | null {
  const isKnown = (rest: string) => tagsEveryone(rest.slice(0, 5)) || taggedPeople(rest, people).some((p) => rest.startsWith(p.name, 1))
  const found = [...text.matchAll(TAG_MARK)].map(({ index }) => text.slice(index)).find((rest) => rest === '@' || (/^@[\p{L}\p{N}]/u.test(rest) && !isKnown(rest)))
  return found ? /^@(?:[\p{L}\p{N}._/-]*[\p{L}\p{N}])?/u.exec(found)![0] : null
}

/** The beginning of a message, so that its author knows which one is answered. Its tags are taken out: only the user decides who gets a message. */
export function quoteOf(item: Item): string {
  const question = item.kind === 'closing' ? safeAsksOf(item.text).at(-1) : undefined
  const line = shorten(question ?? shortText(item) ?? item.text, QUOTE_LENGTH).replace(/\s+/g, ' ').trim()
  return `> ${line.replace(TAG_MARK, '')}\n\n`
}
