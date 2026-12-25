/** Where the reader was in a list: the topmost visible message, and how far it was scrolled out of view. */
export interface Place { id: string; at: string; offset: number; /** The reader was at the end, and this is the last message. */ end?: true }

function isPlace(value: unknown): value is Place {
  if (typeof value !== 'object' || value === null) return false
  const { id, at, offset } = value as Partial<Record<keyof Place, unknown>>
  return typeof id === 'string' && typeof at === 'string' && typeof offset === 'number'
}

export function loadPlace(key: string): Place | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? 'null')
    return isPlace(value) ? value : null
  } catch {
    // Not written by this version: the list opens as if for the first time.
    return null
  }
}

export const savePlace = (key: string, place: Place): void => localStorage.setItem(key, JSON.stringify(place))
