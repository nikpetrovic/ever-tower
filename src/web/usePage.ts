import { useCallback, useEffect, useMemo, useState } from 'react'

/** Which part of the Tasks page is open. */
export interface TasksPlace { project?: string; task?: string; request?: string }

const TASKS = '#tasks'
const SETTINGS = '#settings'
const TRASH = '#trash'
const KEYS = ['project', 'task', 'request'] as const

export function parsePlace(hash: string): TasksPlace | null {
  if (hash !== TASKS && !hash.startsWith(`${TASKS}?`)) return null
  const params = new URLSearchParams(hash.slice(TASKS.length + 1))
  return Object.fromEntries(KEYS.flatMap((k) => (params.get(k) ? [[k, params.get(k)!]] : [])))
}
export function placeHash(place: TasksPlace): string {
  const params = new URLSearchParams(KEYS.flatMap((k) => (place[k] ? [[k, place[k]]] : [])))
  return params.size > 0 ? `${TASKS}?${params.toString()}` : TASKS
}

const isPage = (hash: string) => hash === SETTINGS || hash === TRASH || parsePlace(hash) !== null

/** Which page is open instead of a conversation. It is in the address, so that Back and reload work. */
export function usePage() {
  const [hash, setHash] = useState(() => location.hash)
  useEffect(() => {
    const read = () => setHash(location.hash)
    window.addEventListener('popstate', read)
    window.addEventListener('hashchange', read)
    return () => {
      window.removeEventListener('popstate', read)
      window.removeEventListener('hashchange', read)
    }
  }, [])
  const go = useCallback((next: string) => {
    if (next !== location.hash && (next || isPage(location.hash))) history.pushState(null, '', `${location.pathname}${location.search}${next}`)
    setHash(next)
  }, [])
  const setTasksPlace = useCallback((place: TasksPlace) => go(placeHash(place)), [go])
  const openSettings = useCallback(() => go(SETTINGS), [go])
  const openTrash = useCallback(() => go(TRASH), [go])
  const closePage = useCallback(() => go(''), [go])
  return { tasksPlace: useMemo(() => parsePlace(hash), [hash]), setTasksPlace, isOnSettings: hash === SETTINGS, openSettings, isOnTrash: hash === TRASH, openTrash, closePage }
}
