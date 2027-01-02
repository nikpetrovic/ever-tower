export type TrashKind = 'task' | 'request' | 'workflow' | 'role' | 'conversation' | 'group'
export interface TrashEntry {
  id: string
  kind: TrashKind
  name: string
  /** When it was deleted. */
  at: string
  /** Missing for what belongs to no single project. */
  project?: string
}

/** How long deleted things can be restored. */
export const TRASH_DAYS = 7
const DAY_MS = 24 * 60 * 60_000
export const isOver = ({ at }: Pick<TrashEntry, 'at'>, now: number): boolean => now - Date.parse(at) >= TRASH_DAYS * DAY_MS
/** Days until it is gone for good, at least one. */
export const daysLeft = ({ at }: Pick<TrashEntry, 'at'>, now: number): number => Math.max(1, Math.ceil(TRASH_DAYS - (now - Date.parse(at)) / DAY_MS))
