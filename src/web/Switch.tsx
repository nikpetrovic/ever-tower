import { useId } from 'react'
import type { ReactNode } from 'react'

/** Something that is on or off, with what it means. */
export function Switch({ name, isOn, onChange, children }: { name: string; isOn: boolean; onChange: (on: boolean) => void; children: ReactNode }) {
  const id = useId()
  return (
    <div className="switch-row">
      <div><b>{name}</b><p id={id} className="hint">{children}</p></div>
      <button type="button" role="switch" className="switch" aria-label={name} aria-describedby={id} aria-checked={isOn} onClick={() => onChange(!isOn)}><span>{isOn ? 'On' : 'Off'}</span></button>
    </div>
  )
}
