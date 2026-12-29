import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { Item } from '../shared/types.ts'

/** Messages that wait for an answer and that the user has seen whole, from their beginning to their end. */
export interface Reading { read: ReadonlySet<string>; /** Those of them that are on the screen now. */ onScreen: ReadonlySet<string>; report: (id: string, now: { isRead: boolean; isOnScreen: boolean }) => void }
export const ReadingContext = createContext<Reading>({ read: new Set(), onScreen: new Set(), report: () => {} })

const withId = (all: ReadonlySet<string>, id: string, isIn: boolean): ReadonlySet<string> =>
  (all.has(id) === isIn ? all : new Set(isIn ? [...all, id] : [...all].filter((x) => x !== id)))

export function useReadMessages(): Reading {
  const [read, setRead] = useState<ReadonlySet<string>>(new Set())
  const [onScreen, setOnScreen] = useState<ReadonlySet<string>>(new Set())
  const report = useCallback<Reading['report']>((id, now) => {
    setRead((all) => withId(all, id, now.isRead))
    setOnScreen((all) => withId(all, id, now.isOnScreen))
  }, [])
  return useMemo(() => ({ read, onScreen, report }), [read, onScreen, report])
}

type Part = 'start' | 'end' | 'all'
const UNSEEN = { start: false, end: false, all: false }
const SEEN = { start: true, end: true, all: true }

/** Watches one message. `key` stands for the text that is shown whole, and is null while only a part is shown. */
export function useReading(item: Item, key: string | null) {
  const { report } = useContext(ReadingContext)
  const [start, end, all] = [useRef<HTMLSpanElement>(null), useRef<HTMLSpanElement>(null), useRef<HTMLDivElement>(null)]
  const [seen, setSeen] = useState<{ key: string | null } & Record<Part, boolean>>({ key: null, ...UNSEEN })
  useEffect(() => {
    if (key === null) return setSeen({ key, ...UNSEEN })
    // Every browser has it. Without a screen there is nothing to watch.
    if (typeof IntersectionObserver === 'undefined') return setSeen({ key, ...SEEN })
    setSeen({ key, ...UNSEEN })
    const observer = new IntersectionObserver((entries) => setSeen((before) => entries.reduce((now, { target, isIntersecting }) => {
      const part = (target as HTMLElement).dataset.part as Part
      // A message can be longer than the screen, so its ends don't have to be there at the same time.
      return { ...now, [part]: isIntersecting || (part !== 'all' && now[part]) }
    }, before)))
    for (const { current } of [start, end, all]) if (current) observer.observe(current)
    return () => observer.disconnect()
  }, [key])
  const isRead = key !== null && seen.key === key && seen.start && seen.end
  const isOnScreen = isRead && seen.all
  useEffect(() => {
    if (!isRead) return
    report(item.id, { isRead, isOnScreen })
    return () => report(item.id, { isRead: false, isOnScreen: false })
  }, [item.id, isRead, isOnScreen])
  return { start, end, all, isRead }
}
