import { useState } from 'react'
import { uploadPhoto } from './api.ts'

export interface Choosable { photo: string; label: string }

interface Props { photos: Choosable[]; /** None of them is free. */ needsNew: boolean; chosen: string | null; onChoose: (photo: string) => void }

/** Only photos nobody has ever had. The user can always bring one. */
export function PhotoChoice({ photos, needsNew, chosen, onChoose }: Props) {
  const [error, setError] = useState<string | null>(null)
  const upload = (file: File) => uploadPhoto(file).then((photo) => { setError(null); onChoose(photo) }).catch((e: Error) => setError(e.message))
  const isOwn = chosen !== null && !photos.some((p) => p.photo === chosen)
  return (
    <>
      {photos.length > 0 && <div className="portraits" role="radiogroup" aria-label="Photo">
        {photos.map((p) => (
          <label key={p.photo}>
            <input type="radio" name="photo" aria-label={p.label} checked={p.photo === chosen} onChange={() => onChoose(p.photo)} />
            <img src={p.photo} alt="" width={60} height={60} />
          </label>
        ))}
      </div>}
      <p className="role hint">{needsNew ? 'Every photo that fits has been used, and none is used twice. Please choose a new one.' : 'These photos come with EverTower, which can’t create new ones here. You can also use your own.'}</p>
      {isOwn && <div className="portraits"><img src={chosen} alt="The new photo" width={60} height={60} /></div>}
      <label htmlFor="agent-photo">{needsNew ? 'Photo' : 'Your own photo'}</label>
      <input id="agent-photo" type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => { const file = e.target.files?.[0]; if (file) void upload(file) }} />
      <small>JPEG, PNG or WebP, up to 2 MB</small>
      {error && <p className="error" role="alert">{error}</p>}
    </>
  )
}
