import { useState } from 'react'
import type { Status } from '../shared/types.ts'

/**
 * How often the status has changed since it was first shown. As a React key it starts the animation again.
 * "About" says whose status it is: when that changes, the new status is not a change.
 */
export function useStatusChanges(status: Status | undefined, about: string): number {
  const [seen, setSeen] = useState({ status, about, changes: 0 })
  if (seen.status !== status || seen.about !== about) setSeen({ status, about, changes: seen.changes + Number(seen.about === about) })
  return seen.changes
}
