import { useId, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent, RefObject } from 'react'
import { findTag, insertTag, matchPeople } from '../shared/tags.ts'
import type { TypedTag } from '../shared/tags.ts'
import type { Person } from '../shared/types.ts'
import { Face } from './people.tsx'

interface Props { box: RefObject<HTMLTextAreaElement | null>; text: string; people: Person[]; onChange: (text: string) => void; onEnter: () => void }

/** A text box that offers people after an "@". Enter chooses a person or sends; Shift+Enter starts a new line. */
export function TagBox({ box, text, people, onChange, onEnter }: Props) {
  const listId = useId()
  const [tag, setTag] = useState<TypedTag | null>(null)
  const [active, setActive] = useState(0)
  const caret = useRef<number | null>(null)
  // A name that is already complete needs no more help.
  const matches = tag ? matchPeople(people, tag.query).filter((p) => p.name !== tag.query) : []

  useLayoutEffect(() => {
    if (caret.current === null) return
    box.current?.setSelectionRange(caret.current, caret.current)
    caret.current = null
  }, [text])

  const look = () => {
    const { value, selectionStart, selectionEnd } = box.current!
    const next = selectionStart === selectionEnd ? findTag(value, selectionStart) : null
    if (next?.start === tag?.start && next?.query === tag?.query) return
    setTag(next)
    setActive(0)
  }
  const choose = (person: Person) => {
    const result = insertTag(text, tag!, person.name)
    caret.current = result.caret
    setTag(null)
    onChange(result.text)
    box.current?.focus()
  }
  const onKeyDown = (e: KeyboardEvent) => {
    // Safari marks the Enter that ends a composed character only with this old code.
    const isComposing = e.nativeEvent.isComposing || e.keyCode === 229
    if (isComposing || (e.key === 'Enter' && e.shiftKey)) return
    if (matches.length === 0) {
      if (e.key !== 'Enter') return
      e.preventDefault()
      // A key held down after choosing a person must not send.
      if (!e.repeat) onEnter()
      return
    }
    const actions: Record<string, () => void> = {
      ArrowDown: () => setActive((active + 1) % matches.length),
      ArrowUp: () => setActive((active + matches.length - 1) % matches.length),
      Enter: () => choose(matches[active]!),
      Tab: () => choose(matches[active]!),
      Escape: () => setTag(null),
    }
    const action = actions[e.key]
    if (!action) return
    e.preventDefault()
    action()
  }
  return (
    <div className="tag-box">
      {matches.length > 0 && (
        <ul id={listId} role="listbox" aria-label="People">
          {matches.map((p, i) => (
            <li key={p.id} id={`${listId}-${i}`} role="option" aria-label={p.name} aria-selected={i === active}
              onMouseDown={(e) => e.preventDefault()} onClick={() => choose(p)}>
              <Face person={p} size={30} /><span>{p.name}<small>{p.repo} {p.role}</small></span>
            </li>
          ))}
        </ul>
      )}
      <textarea ref={box} value={text} rows={4} maxLength={10_000} placeholder="Write a message. Type @ to choose who gets it. Shift+Enter starts a new line."
        role="combobox" aria-label="Message" aria-autocomplete="list" aria-expanded={matches.length > 0} aria-controls={listId}
        aria-activedescendant={matches.length > 0 ? `${listId}-${active}` : undefined}
        onChange={(e) => { onChange(e.target.value); look() }} onSelect={look} onKeyDown={onKeyDown} onBlur={() => setTag(null)} />
    </div>
  )
}
