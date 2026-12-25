import { useRef } from 'react'
import type { KeyboardEvent, PointerEvent, ReactNode } from 'react'
import { useStored } from './useStored.ts'

const DEFAULT_WIDTH = 340
/** Also in styles.css, for when the window itself gets smaller. */
const MIN_WIDTH = 280
const ROOM_FOR_THE_REST = 660
const KEY_STEP = 20

const widest = () => Math.max(MIN_WIDTH, window.innerWidth - ROOM_FOR_THE_REST)
const fit = (width: number) => Math.round(Math.min(widest(), Math.max(MIN_WIDTH, width)))

interface Props { label: string; className: string; children: ReactNode }

/** The panel on the right, whose left edge can be dragged. Whatever it shows has the same width, which the browser remembers. */
export function ResizablePanel({ label, className, children }: Props) {
  const [stored, setStored] = useStored('toYouWidth', String(DEFAULT_WIDTH))
  const width = Number.parseInt(stored, 10) || DEFAULT_WIDTH
  const drag = useRef<{ x: number; width: number } | null>(null)
  const resize = (next: number) => setStored(String(fit(next)))

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture?.(e.pointerId)
    // The visible width, which a small window can make smaller than the remembered one.
    drag.current = { x: e.clientX, width: Math.min(width, widest()) }
  }
  const onPointerMove = (e: PointerEvent) => {
    if (drag.current) resize(drag.current.width + drag.current.x - e.clientX)
  }
  const stop = () => { drag.current = null }
  const onKeyDown = (e: KeyboardEvent) => {
    const step = { ArrowLeft: KEY_STEP, ArrowRight: -KEY_STEP }[e.key]
    if (!step) return
    e.preventDefault()
    resize(Math.min(width, widest()) + step)
  }
  return (
    <aside className={`side-panel ${className}`} aria-label={label} style={{ width }}>
      <div className="edge" role="separator" aria-orientation="vertical" aria-label="Width of the panel" title="Drag to change the width. Double-click to reset."
        aria-valuenow={width} aria-valuemin={MIN_WIDTH} aria-valuemax={widest()} tabIndex={0}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={stop} onLostPointerCapture={stop}
        onDoubleClick={() => resize(DEFAULT_WIDTH)} onKeyDown={onKeyDown} />
      {children}
    </aside>
  )
}
