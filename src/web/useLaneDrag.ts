import { useEffect, useRef, useState } from 'react'
import type { PointerEvent } from 'react'

/** Smaller movements are clicks. */
const START_DISTANCE = 5
/** Close to the edge of the list, it scrolls along. */
const EDGE = 40
const SCROLL_STEP = 14

interface Start { id: string; from: number; x: number; scrollLeft: number; active: boolean }
export interface LaneDrag { id: string; shift: number; from: number; to: number }

/** Drags a lane by its head. Nothing changes until it is dropped; Escape cancels. */
export function useLaneDrag(ids: string[], onMove: (id: string, to: number) => void) {
  const start = useRef<Start | null>(null)
  const [drag, setDrag] = useState<LaneDrag | null>(null)
  const cancel = () => {
    start.current = null
    setDrag(null)
  }
  const isDragging = drag !== null
  useEffect(() => {
    if (!isDragging) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') cancel() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isDragging])

  const onPointerDown = (e: PointerEvent<HTMLElement>, id: string) => {
    const button = e.target instanceof Element && e.target.closest('button')
    if (e.button !== 0 || (button && !button.classList.contains('move-lane'))) return
    e.currentTarget.setPointerCapture?.(e.pointerId)
    start.current = { id, from: ids.indexOf(id), x: e.clientX, scrollLeft: e.currentTarget.closest('.list')?.scrollLeft ?? 0, active: false }
  }
  const onPointerMove = (e: PointerEvent<HTMLElement>) => {
    const s = start.current
    if (!s || (!s.active && Math.abs(e.clientX - s.x) < START_DISTANCE)) return
    start.current = { ...s, active: true }
    const list = e.currentTarget.closest('.list')
    if (list) {
      const { left, right } = list.getBoundingClientRect()
      if (e.clientX < left + EDGE) list.scrollLeft -= SCROLL_STEP
      else if (e.clientX > right - EDGE) list.scrollLeft += SCROLL_STEP
    }
    const others = [...(e.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[data-lane]') ?? [])].filter((h) => h.dataset.lane !== s.id)
    const to = others.filter((h) => {
      const { left, width } = h.getBoundingClientRect()
      return left + width / 2 < e.clientX
    }).length
    setDrag({ id: s.id, from: s.from, to, shift: e.clientX - s.x + (list?.scrollLeft ?? 0) - s.scrollLeft })
  }
  const onPointerUp = () => {
    if (drag && start.current && drag.to !== drag.from) onMove(drag.id, drag.to)
    cancel()
  }
  return { drag, handlers: (id: string) => ({ onPointerDown: (e: PointerEvent<HTMLElement>) => onPointerDown(e, id), onPointerMove, onPointerUp, onLostPointerCapture: cancel }) }
}
