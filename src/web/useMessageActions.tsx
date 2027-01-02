import { useContext } from 'react'
import type { ReactNode } from 'react'
import type { Item } from '../shared/types.ts'
import { useAnswering } from './answering.ts'
import { DirectoryContext } from './people.tsx'
import { RemoveMessage } from './RemoveMessage.tsx'

/** What the user can do with a message in the list, the lanes and the windows. */
export function useMessageActions(item: Item): ReactNode {
  const { openMessage } = useContext(DirectoryContext)
  const { author, place } = useAnswering(item)
  if (item.outgoing) return <RemoveMessage item={item} />
  if (!author || !openMessage) return null
  return <button type="button" className="answer" onClick={() => openMessage(item.id)}>{place?.place === 'console' ? 'How to answer' : 'Answer'}</button>
}
