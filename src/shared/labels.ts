import { gist } from './short.ts'
import { neededIn } from './needed.ts'
import type { Item } from './types.ts'

export type Label = 'forYou' | 'needed' | 'answered' | 'question' | 'done' | 'aside' | 'replaced' | 'info' | 'note' | 'editedNote' | 'update'

/** Marked as finished, at the start or anywhere later as DONE. */
export const isDone = (text: string): boolean => /^\[done\b/i.test(text) || /\bDONE\b/.test(text)

/** Judges only the summary or first sentence of a long message: nearly every one has a question mark somewhere. */
function asksSomething(item: Item): boolean {
  const words = gist(item).replace(/`[^`]*`/g, ' ')
  return /\?(?=$|[\s"'”’)\]*])/.test(words)
}

/** What a message is, at a glance. The user's own messages show their delivery instead. */
export function labelsOf(item: Item): Label[] {
  if (item.outgoing) return []
  if (item.aside) return ['aside']
  if (item.kind === 'update') return ['update']
  if (item.kind === 'closing') {
    const closing = { open: ['forYou', neededIn(item.text).length > 0 ? 'needed' : 'question'], done: ['answered'], replaced: ['replaced'] } as const
    return item.forYou ? [...closing[item.forYou]] : ['info']
  }
  if (item.forYou === 'done' || item.forYou === 'replaced') return [item.forYou]
  const question: Label[] = asksSomething(item) ? ['question'] : []
  if (item.forYou === 'open') return ['forYou', ...question]
  if (item.via !== 'note') return question
  if (isDone(item.text)) return ['done']
  return [item.isInfo ? 'info' : item.edited ? 'editedNote' : 'note', ...question]
}
