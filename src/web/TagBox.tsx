import { useId, useLayoutEffect, useRef, useState } from 'react'
import { jobOf } from '../shared/profile.ts'
import type { KeyboardEvent, RefObject } from 'react'
import { findTag, insertTag, matchPeople } from '../shared/tags.ts'
import type { TypedTag } from '../shared/tags.ts'
import type { Person } from '../shared/types.ts'
import { Face } from './people.tsx'

interface Props { box: RefObject<HTMLTextAreaElement | null>; text: string; people: Person[]; onChange: (text: string) => void; onEnter: () => void; placeholder: string; /** Whether "@all" is offered. */ offersAll: boolean; /** Keys for a suggested reply, while there is one. */ suggestion?: { use: () => void; hide: () => void } | undefined }

interface Offer { name: string; about: string; /** Missing for everyone. */ person?: Person }

/** A text box that offers people after an "@". Enter chooses a person or sends; Shift+Enter starts a new line. */
export function TagBox({ box, text, people, onChange, onEnter, placeholder, offersAll, suggestion }: Props) {
  const listId = useId()
  const [tag, setTag] = useState<TypedTag | null>(null)
  const [active, setActive] = useState(0)
  const caret = useRef<number | null>(null)
  // A name that is already complete needs no more help.
  const offers: Offer[] = tag ? [
    ...matchPeople(people, tag.query).map((p) => ({ name: p.name, about: jobOf(p), person: p })),
    // Last, so that Enter after "@" never chooses everyone by accident.
    ...(offersAll && 'all'.startsWith(tag.query.toLowerCase()) ? [{ name: 'all', about: 'Everyone running, and everyone has to reply' }] : []),
  ] : []
  const matches = offers.filter((o) => o.name !== tag!.query)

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
  const choose = ({ name }: Offer) => {
    const result = insertTag(text, tag!, name)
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
      const isPlain = !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey
      if (suggestion && isPlain && (e.key === 'Tab' || e.key === 'Escape')) {
        e.preventDefault()
        return e.key === 'Tab' ? suggestion.use() : suggestion.hide()
      }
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
            <li key={p.name} id={`${listId}-${i}`} role="option" aria-label={p.name} aria-selected={i === active}
              onMouseDown={(e) => e.preventDefault()} onClick={() => choose(p)}>
              {p.person ? <Face person={p.person} size={30} /> : <span className="face stranger" style={{ width: 30, height: 30 }} aria-hidden="true">@</span>}<span>{p.name}<small>{p.about}</small></span>
            </li>
          ))}
        </ul>
      )}
      <textarea ref={box} value={text} rows={4} maxLength={10_000} placeholder={placeholder}
        role="combobox" aria-label="Message" aria-autocomplete="list" aria-expanded={matches.length > 0} aria-controls={listId}
        aria-activedescendant={matches.length > 0 ? `${listId}-${active}` : undefined}
        onChange={(e) => { onChange(e.target.value); look() }} onSelect={look} onKeyDown={onKeyDown} onBlur={() => setTag(null)} />
    </div>
  )
}
