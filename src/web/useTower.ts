import { useCallback, useEffect, useRef, useState } from 'react'
import type { TowerEvent, TowerState } from '../shared/types.ts'
import { loadState } from './api.ts'

const RETRY_MS = 2000

export function applyEvent(state: TowerState, event: TowerEvent): TowerState {
  switch (event.type) {
    case 'items': {
      const gone = new Set([...event.removed, ...event.items.map((i) => i.id)])
      return { ...state, items: [...state.items.filter((i) => !gone.has(i.id)), ...event.items] }
    }
    case 'states': return { ...state, states: event.states }
    case 'running': return { ...state, running: event.running }
    case 'imports': return { ...state, imports: event.imports }
    case 'replacements': return { ...state, replacements: event.replacements }
    case 'queue': return { ...state, queue: event.queue }
    case 'signal': return { ...state, signal: event.signal }
    case 'conversations': return { ...state, conversations: event.conversations }
    case 'mail': return { ...state, mail: event.mail }
    case 'places': return { ...state, places: event.places }
    case 'warnings': return { ...state, warnings: event.warnings }
  }
}

export interface Tower { state: TowerState | null; connected: boolean; reload: () => Promise<void> }

/** Keeps the page in step with ever-tower, also after the connection was lost. */
export function useTower(): Tower {
  const [state, setState] = useState<TowerState | null>(null)
  const [connected, setConnected] = useState(false)
  /** Events that arrive while the full state is loading; they may be newer than it. */
  const waiting = useRef<TowerEvent[] | null>(null)

  const reload = useCallback(async () => {
    const queue: TowerEvent[] = []
    waiting.current = queue
    try {
      const loaded = await loadState()
      setState(queue.reduce(applyEvent, loaded))
    } finally {
      if (waiting.current === queue) waiting.current = null
    }
  }, [])

  useEffect(() => {
    let source: EventSource
    let retry: ReturnType<typeof setTimeout> | undefined
    const connect = () => {
      source = new EventSource('/api/events')
      source.onopen = () => {
        reload().then(() => setConnected(true), () => fail())
      }
      source.onmessage = (message: MessageEvent<string>) => {
        const event = JSON.parse(message.data) as TowerEvent
        waiting.current?.push(event)
        setState((s) => s && applyEvent(s, event))
      }
      source.onerror = () => fail()
    }
    const fail = () => {
      setConnected(false)
      source.close()
      clearTimeout(retry)
      retry = setTimeout(connect, RETRY_MS)
    }
    connect()
    return () => {
      source.close()
      clearTimeout(retry)
    }
  }, [reload])

  return { state, connected, reload }
}
