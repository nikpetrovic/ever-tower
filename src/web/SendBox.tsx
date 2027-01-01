import type { ComponentPropsWithRef, KeyboardEvent } from 'react'

interface Props extends Omit<ComponentPropsWithRef<'textarea'>, 'value' | 'onChange' | 'onKeyDown'> {
  text: string
  onText: (text: string) => void
  /** Does the same as the button next to it. */
  onEnter: () => void
  /** Keys with another meaning at the moment. Says whether it used the key. */
  onKey?: ((e: KeyboardEvent) => boolean) | undefined
}

/** For every text that is sent with Enter. Shift+Enter starts a new line. */
export function SendBox({ text, onText, onEnter, onKey, ...rest }: Props) {
  const onKeyDown = (e: KeyboardEvent) => {
    // Safari marks the Enter that ends a composed character only with this old code.
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    if (e.key === 'Enter' && e.shiftKey) return
    if (onKey?.(e)) return e.preventDefault()
    if (e.key !== 'Enter') return
    e.preventDefault()
    // A key that is held down must not send again, or right after choosing something.
    if (!e.repeat) onEnter()
  }
  return <textarea {...rest} value={text} onChange={(e) => onText(e.target.value)} onKeyDown={onKeyDown} />
}
