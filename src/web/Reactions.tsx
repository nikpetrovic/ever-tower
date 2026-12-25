import { useContext } from 'react'
import type { Item } from '../shared/types.ts'
import { DirectoryContext } from './people.tsx'

/** What agents answered with only emoji. */
export function Reactions({ item }: { item: Item }) {
  const { people } = useContext(DirectoryContext)
  const reactions = (item.copies ?? [item]).flatMap((c) => c.reactions ?? [])
  if (reactions.length === 0) return null
  return (
    <ul className="reactions" aria-label="Reactions">
      {reactions.map(({ personId, emoji }, i) => {
        const name = people.find((p) => p.id === personId)?.name ?? 'Unknown'
        return <li key={i} title={name}><span>{emoji}</span> {name.split(' ')[0]}</li>
      })}
    </ul>
  )
}
