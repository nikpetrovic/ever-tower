import { useState } from 'react'
import { fitsRole, namesFor, suggestName } from '../shared/portraits.ts'
import type { Person } from '../shared/types.ts'

/** Typed by the user, or suggested. A suggestion belongs to a photo and a role, so it goes when they change. */
export interface TypedName { text: string; isOwn: boolean }
export const keepOwn = (name: TypedName | null): TypedName | null => (name?.isOwn ? name : null)

interface Props { id: string; value: string; onChange: (name: TypedName) => void; photo: string | null; /** Null when the photo doesn't tell. */ isMan: boolean | null; role: string; project: string; people: Person[]; seed: string }

/** A name to type, or to have suggested. */
export function NameField({ id, value, onChange, photo, isMan, role, project, people, seed }: Props) {
  const [round, setRound] = useState(0)
  const suggest = (man: boolean) => {
    const names = namesFor(photo ?? '', man, people, seed).filter((n) => n !== value.split(' ')[0])
    if (names.length === 0) return
    onChange({ text: suggestName({ firstName: names[round % names.length]! }, role, project), isOwn: false })
    setRound(round + 1)
  }
  return (
    <>
      <label htmlFor={id}>Name</label>
      <input id={id} type="text" value={value} maxLength={80} onChange={(e) => onChange({ text: e.target.value, isOwn: true })} />
      <p className="role hint name-ideas">
        {isMan !== null
          ? <button type="button" className="quiet" onClick={() => suggest(isMan)}>Suggest another name</button>
          : <>
              <button type="button" className="quiet" onClick={() => suggest(true)}>Suggest a man’s name</button>
              {fitsRole({ isMan: false }, role) && <button type="button" className="quiet" onClick={() => suggest(false)}>Suggest a woman’s name</button>}
            </>}
      </p>
    </>
  )
}
