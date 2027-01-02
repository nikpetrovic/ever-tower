import { useContext } from 'react'
import type { AnswerPlace } from '../shared/asks.ts'
import { placeOf, toolOf } from '../shared/asks.ts'
import type { Item, Person } from '../shared/types.ts'
import { DirectoryContext } from './people.tsx'

/** Who gets an answer to a message, and where it has to be given. Nobody for the user's own words, and for those who can't get messages any more. */
export function useAnswering(item: Item): { author: Person | undefined; place: AnswerPlace | null } {
  const { people, states } = useContext(DirectoryContext)
  const { from } = item
  const author = from.type === 'person' && !item.outgoing ? people.find((p) => p.id === from.personId) : undefined
  return { author, place: author ? placeOf(item, states.find((s) => s.personId === author.id), toolOf(item, author)) : null }
}
