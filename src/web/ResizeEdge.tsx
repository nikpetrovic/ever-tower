import { useRef } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'

const KEY_STEP = 20

interface Props { label: string; /** Which edge of its area it is. */ side: 'left' | 'right'; width: number; min: number; /** Asked again each time, because the window can change. */ max: () => number; standard: number; onWidth: (width: number) => void }

/** An edge that changes the width of its area: by dragging, with the arrow keys, and back with a double click. */
export function ResizeEdge({ label, side, width, min, max, standard, onWidth }: Props) {
  const drag = useRef<{ x: number; width: number } | null>(null)
  const widest = () => Math.max(min, max())
  const resize = (next: number) => onWidth(Math.round(Math.min(widest(), Math.max(min, next))))
  const wider = side === 'right' ? 1 : -1
  // The visible width, which a small window can make smaller than the remembered one.
  const visible = () => Math.min(width, widest())

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture?.(e.pointerId)
    drag.current = { x: e.clientX, width: visible() }
  }
  const onPointerMove = (e: PointerEvent) => {
    if (drag.current) resize(drag.current.width + wider * (e.clientX - drag.current.x))
  }
  const stop = () => { drag.current = null }
  const onKeyDown = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -KEY_STEP, ArrowRight: KEY_STEP }[e.key]
    if (!step) return
    e.preventDefault()
    resize(visible() + wider * step)
  }
  return (
    <div className={`edge ${side}`} role="separator" aria-orientation="vertical" aria-label={label} title="Drag to change the width. Double-click to reset."
      aria-valuenow={visible()} aria-valuemin={min} aria-valuemax={widest()} tabIndex={0}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={stop} onLostPointerCapture={stop}
      onDoubleClick={() => resize(standard)} onKeyDown={onKeyDown} />
  )
}
