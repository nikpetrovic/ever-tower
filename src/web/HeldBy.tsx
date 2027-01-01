import { useContext } from 'react'
import type { Task } from '../shared/tasks.ts'
import { DirectoryContext } from './people.tsx'

/** Who has put tasks on hold, when it wasn't the user with a button. */
export function HeldBy({ tasks }: { tasks: Task[] }) {
  const { everyone } = useContext(DirectoryContext)
  const by = tasks.find((t) => t.heldBy)?.heldBy
  return by ? <>{everyone.find((p) => p.id === by)?.name ?? 'An agent'} put it there, in an answer to you.</> : null
}
