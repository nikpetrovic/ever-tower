import { useCallback, useEffect, useState } from 'react'

/** Which part of the Tasks page is open. */
export interface TasksPlace { project?: string; task?: string; request?: string }

const NAME = '#tasks'
const KEYS = ['project', 'task', 'request'] as const

export function parsePlace(hash: string): TasksPlace | null {
  if (hash !== NAME && !hash.startsWith(`${NAME}?`)) return null
  const params = new URLSearchParams(hash.slice(NAME.length + 1))
  return Object.fromEntries(KEYS.flatMap((k) => (params.get(k) ? [[k, params.get(k)!]] : [])))
}
export function placeHash(place: TasksPlace): string {
  const params = new URLSearchParams(KEYS.flatMap((k) => (place[k] ? [[k, place[k]]] : [])))
  return params.size > 0 ? `${NAME}?${params.toString()}` : NAME
}

/** The place is in the address, so that Back and reload work. Null when another page is open. */
export function useTasksPlace(): [TasksPlace | null, (place: TasksPlace | null) => void] {
  const [place, setPlace] = useState(() => parsePlace(location.hash))
  useEffect(() => {
    const read = () => setPlace(parsePlace(location.hash))
    window.addEventListener('popstate', read)
    window.addEventListener('hashchange', read)
    return () => {
      window.removeEventListener('popstate', read)
      window.removeEventListener('hashchange', read)
    }
  }, [])
  const go = useCallback((next: TasksPlace | null) => {
    const hash = next ? placeHash(next) : ''
    if (hash !== location.hash && (next || parsePlace(location.hash))) history.pushState(null, '', `${location.pathname}${location.search}${hash}`)
    setPlace(next)
  }, [])
  return [place, go]
}
