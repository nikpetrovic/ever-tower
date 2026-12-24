import { useState } from 'react'
import { findSecrets } from '../shared/mask.ts'

function Hidden({ secret }: { secret: string }) {
  const [open, setOpen] = useState(false)
  if (open) return <>{secret}</>
  return <button type="button" className="hidden-text" aria-label="Show hidden text" onClick={() => setOpen(true)}>••••••••</button>
}

/** Shows a message exactly as written; only likely secrets are covered until clicked. */
export function MessageText({ text }: { text: string }) {
  const secrets = findSecrets(text)
  return (
    <div className="text">
      {secrets.map(({ start, end }, i) => [
        text.slice(secrets[i - 1]?.end ?? 0, start),
        <Hidden key={`${start} ${end} ${text.slice(start, end)}`} secret={text.slice(start, end)} />,
      ])}
      {text.slice(secrets.at(-1)?.end ?? 0)}
    </div>
  )
}
