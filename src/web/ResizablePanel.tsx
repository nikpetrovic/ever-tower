import type { ReactNode } from 'react'
import { menuWidth } from './menuWidth.ts'
import { ResizeEdge } from './ResizeEdge.tsx'
import { useStored } from './useStored.ts'

const DEFAULT_WIDTH = 340
/** Also in styles.css, for when the window itself gets smaller. */
const MIN_WIDTH = 280
const ROOM_FOR_MESSAGES = 424

interface Props { label: string; className: string; children: ReactNode }

/** The panel on the right, whose left edge can be dragged. Whatever it shows has the same width, which the browser remembers. */
export function ResizablePanel({ label, className, children }: Props) {
  const [stored, setStored] = useStored('toYouWidth', String(DEFAULT_WIDTH))
  const width = Number.parseInt(stored, 10) || DEFAULT_WIDTH
  return (
    <aside className={`side-panel ${className}`} aria-label={label} style={{ width }}>
      <ResizeEdge label="Width of the panel" side="left" width={width} min={MIN_WIDTH} max={() => window.innerWidth - menuWidth() - ROOM_FOR_MESSAGES} standard={DEFAULT_WIDTH} onWidth={(w) => setStored(String(w))} />
      {children}
    </aside>
  )
}
