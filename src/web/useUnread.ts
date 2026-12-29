import { useEffect, useLayoutEffect, useState } from 'react'
import type { Item } from '../shared/types.ts'

/** Older messages count as read, so that the browser doesn't have to remember all of them. */
const REMEMBERED_MS = 24 * 60 * 60 * 1000
const KEY = 'read'

interface Read { /** Everything up to here is read. */ since: string; /** What is read after that, with its time. */ ids: Record<string, string> }

function load(): Read | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (typeof value !== 'object' || value === null) return null
    const { since, ids } = value as Partial<Read>
    return typeof since === 'string' && typeof ids === 'object' && ids !== null ? { since, ids } : null
  } catch {
    // Not written by this version: starts again with everything read.
    return null
  }
}

const isRead = ({ since, ids }: Read, { id, at }: Item) => at <= since || Object.hasOwn(ids, id)

function withRead(before: Read, items: Item[]): Read {
  const all = { ...before.ids, ...Object.fromEntries(items.map((i) => [i.id, i.at])) }
  const newest = Object.values(all).reduce((a, b) => (a > b ? a : b), '')
  const limit = newest === '' ? '' : new Date(Date.parse(newest) - REMEMBERED_MS).toISOString()
  const since = limit > before.since ? limit : before.since
  return { since, ids: Object.fromEntries(Object.entries(all).filter(([, at]) => at > since)) }
}

/** What either of them has read. Several tabs share one memory, so none may undo what another has read. */
function together(stored: Read | null, read: Read): Read {
  if (!stored) return read
  const since = stored.since > read.since ? stored.since : read.since
  return { since, ids: Object.fromEntries(Object.entries({ ...stored.ids, ...read.ids }).filter(([, at]) => at > since)) }
}

/** Counts new messages, and remembers what has been on the screen. On the first visit nothing is new. */
export function useUnread(items: Item[], onScreen: Item[]): (among: Item[]) => number {
  const [read, setRead] = useState(() => load() ?? withRead({ since: '', ids: {} }, items))
  const [isHidden, setIsHidden] = useState(() => document.visibilityState === 'hidden')
  useEffect(() => {
    const look = () => setIsHidden(document.visibilityState === 'hidden')
    document.addEventListener('visibilitychange', look)
    return () => document.removeEventListener('visibilitychange', look)
  }, [])
  useLayoutEffect(() => {
    if (!isHidden && onScreen.some((i) => !isRead(read, i))) setRead(withRead(read, onScreen))
  }, [onScreen, isHidden, read])
  useEffect(() => localStorage.setItem(KEY, JSON.stringify(together(load(), read))), [read])
  useEffect(() => {
    // Only other tabs cause this event.
    const hear = (event: StorageEvent) => { if (event.key === KEY) setRead((before) => together(load(), before)) }
    window.addEventListener('storage', hear)
    return () => window.removeEventListener('storage', hear)
  }, [])
  return (among) => among.filter((i) => !isRead(read, i)).length
}
