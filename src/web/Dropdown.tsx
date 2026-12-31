import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'

export interface Option { value: string; label: string; /** Said in small, after the label. */ note?: string | undefined; icon?: ReactNode }
interface Props { /** For the label that belongs to it. */ id?: string; /** Without a visible label. */ label?: string; value: string; options: Option[]; onChange: (value: string) => void; disabled?: boolean; placeholder?: string }

const GAP = 4
const HIGHEST = 340
const TYPING_MS = 700

const Content = ({ option: { label, note, icon } }: { option: Option }) => <>{icon}<span className="dropdown-text"><span>{label}</span>{note && <> <small>{note}</small></>}</span></>

/** Chooses one of several. Looks like the other fields, and has the keys that browsers give their own. */
export function Dropdown({ id, label, value, options, onChange, disabled = false, placeholder = 'Choose' }: Props) {
  const listId = useId()
  const button = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const typed = useRef({ text: '', at: 0 })
  const [isOpen, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const chosen = options.findIndex((o) => o.value === value)

  // Safari doesn't focus a button that is clicked, and the keys need the focus.
  const open = () => { button.current?.focus(); setActive(Math.max(chosen, 0)); setOpen(true) }
  const choose = (option: Option | undefined) => {
    setOpen(false)
    if (option && option.value !== value) onChange(option.value)
  }

  // Above everything else, so that no window or panel cuts it off.
  useLayoutEffect(() => {
    const [box, field] = [list.current, button.current]
    if (!isOpen || !box || !field) return
    if (typeof box.showPopover === 'function') {
      box.popover = 'manual'
      box.showPopover()
    }
    const { top, bottom, left, width } = field.getBoundingClientRect()
    const [above, below] = [top - 2 * GAP, window.innerHeight - bottom - 2 * GAP]
    const isAbove = below < Math.min(box.scrollHeight, HIGHEST) && above > below
    Object.assign(box.style, { minWidth: `${width}px`, maxHeight: `${Math.min(HIGHEST, isAbove ? above : below)}px`, ...(isAbove ? { bottom: `${window.innerHeight - top + GAP}px` } : { top: `${bottom + GAP}px` }) })
    box.style.left = `${Math.max(GAP, Math.min(left, window.innerWidth - box.offsetWidth - GAP))}px`
  }, [isOpen])
  useEffect(() => {
    if (!isOpen) return
    // It would stay behind when its field moves.
    const close = (e: Event) => { if (e.target !== list.current) setOpen(false) }
    const onPress = (e: MouseEvent) => {
      const target = e.target as Element
      if (list.current?.contains(target) || button.current?.contains(target)) return
      setOpen(false)
      // The first click beside a window only closes the list, not the window with what was written in it.
      if (target.classList.contains('backdrop')) e.stopPropagation()
    }
    window.addEventListener('mousedown', onPress, true)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => { window.removeEventListener('mousedown', onPress, true); window.removeEventListener('scroll', close, true); window.removeEventListener('resize', close) }
  }, [isOpen])
  useEffect(() => { if (isOpen) list.current?.children[active]?.scrollIntoView?.({ block: 'nearest' }) }, [isOpen, active])

  const find = (key: string) => {
    const now = Date.now()
    const text = (now - typed.current.at < TYPING_MS ? typed.current.text : '') + key.toLowerCase()
    typed.current = { text, at: now }
    const found = options.findIndex((o) => o.label.toLowerCase().startsWith(text))
    if (found < 0) return
    setActive(found)
    setOpen(true)
  }
  const onKeyDown = (e: KeyboardEvent) => {
    const isTyping = e.key === ' ' && typed.current.text !== '' && Date.now() - typed.current.at < TYPING_MS
    if (e.ctrlKey || e.metaKey) return
    if (e.key.length === 1 && (e.key !== ' ' || isTyping)) {
      e.preventDefault()
      return find(e.key)
    }
    if (!isOpen) {
      if (!['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) return
      e.preventDefault()
      return open()
    }
    if (e.key === 'Tab') return setOpen(false)
    const last = options.length - 1
    const next: Record<string, () => void> = {
      ArrowDown: () => setActive(Math.min(active + 1, last)), ArrowUp: () => setActive(Math.max(active - 1, 0)), Home: () => setActive(0), End: () => setActive(last),
      Enter: () => choose(options[active]), ' ': () => choose(options[active]), Escape: () => setOpen(false),
    }
    if (!next[e.key]) return
    e.preventDefault()
    // Escape would close the window around it too.
    e.stopPropagation()
    next[e.key]!()
  }
  return (
    <span className="dropdown">
      <button
        ref={button} id={id} type="button" role="combobox" className="dropdown-field" disabled={disabled} aria-label={label} aria-haspopup="listbox" aria-expanded={isOpen}
        aria-controls={isOpen ? listId : undefined} aria-activedescendant={isOpen ? `${listId}-${active}` : undefined}
        onClick={() => (isOpen ? setOpen(false) : open())} onKeyDown={onKeyDown} onBlur={() => setOpen(false)}
      >
        {options[chosen] ? <Content option={options[chosen]} /> : <span className="dropdown-text">{placeholder}</span>}
        <svg className="dropdown-arrow" width="12" height="8" viewBox="0 0 12 8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m1.500 1.500 4.500 4.500 4.500-4.500" /></svg>
      </button>
      {isOpen && (
        // The field keeps the focus, also when the list is scrolled.
        <ul ref={list} id={listId} role="listbox" aria-label="Choices" className="dropdown-list" onMouseDown={(e) => e.preventDefault()}>
          {options.map((o, i) => (
            <li key={o.value} id={`${listId}-${i}`} role="option" aria-label={o.note ? `${o.label}, ${o.note}` : o.label} aria-selected={i === chosen} className={i === active ? 'active' : undefined} onMouseMove={() => { if (i !== active) setActive(i) }} onClick={() => choose(o)}>
              <Content option={o} />
            </li>
          ))}
        </ul>
      )}
    </span>
  )
}
