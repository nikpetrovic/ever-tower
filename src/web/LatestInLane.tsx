import { useLayoutEffect, useRef, useState } from 'react'
import { findSecrets } from '../shared/mask.ts'
import { noteText, shorten, shortText } from '../shared/short.ts'
import type { Item } from '../shared/types.ts'
import { useParty } from './people.tsx'

const LENGTH = 140
/** Less than this of a message doesn't count as seen. */
const PEEK_PX = 30

/** True while a message of "Others" is in sight. */
function useIsInSight(items: Item[]) {
  const mark = useRef<HTMLSpanElement>(null)
  const [isInSight, setIsInSight] = useState(true)
  useLayoutEffect(() => {
    const heads = mark.current?.closest('.lane-heads')
    const box = heads?.parentElement
    if (!heads || !box) return
    const look = () => {
      const top = heads.getBoundingClientRect().bottom + PEEK_PX
      const bottom = box.getBoundingClientRect().bottom - PEEK_PX
      // Without a height there is no layout to look at.
      setIsInSight(box.clientHeight === 0 || [...box.querySelectorAll('[data-others]')].some((e) => {
        const r = e.getBoundingClientRect()
        return r.bottom > top && r.top < bottom
      }))
    }
    look()
    box.addEventListener('scroll', look, { passive: true })
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(look)
    observer?.observe(box)
    return () => {
      box.removeEventListener('scroll', look)
      observer?.disconnect()
    }
  }, [items])
  return { mark, isInSight }
}

function Latest({ item, time, onShow }: { item: Item; time: string; onShow: (id: string) => void }) {
  const from = useParty(item.from)
  const shown = shortText(item) ?? noteText(item)
  // Checked before shortening, which could cut a password so that it is no longer recognised.
  const text = [item.text, shown].some((t) => findSecrets(t).length > 0) ? 'Click to read it.' : shorten(shown, LENGTH)
  return (
    <button type="button" className="lane-latest" title="Go to this message" onClick={() => onShow(item.id)}>
      <small>Latest here, {time}</small>
      <b>{from.name}</b>
      <span>{text}</span>
    </button>
  )
}

/** Shows the last message at the top of the lane while all of its messages are out of sight, so that it never looks empty. */
export function LatestInLane({ item, time, items, onShow }: { item: Item | null; time: string; items: Item[]; onShow: (id: string) => void }) {
  const { mark, isInSight } = useIsInSight(items)
  return (
    <>
      <span ref={mark} hidden />
      {!isInSight && (item ? <Latest item={item} time={time} onShow={onShow} /> : <p className="lane-latest">No messages yet.</p>)}
    </>
  )
}
