import { useState } from 'react'
import { uploadPhoto } from './api.ts'

export interface Choosable { photo: string; label: string }

interface Props { photos: Choosable[]; /** None of them is free. */ needsNew: boolean; chosen: string | null; onChoose: (photo: string) => void }

/** Only photos nobody has ever had. When none is left, the user brings a new one. */
export function PhotoChoice({ photos, needsNew, chosen, onChoose }: Props) {
  const [error, setError] = useState<string | null>(null)
  const upload = (file: File) => uploadPhoto(file).then((photo) => { setError(null); onChoose(photo) }).catch((e: Error) => setError(e.message))
  const own = photos.find((p) => p.photo === chosen)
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
      {needsNew && <>
      <p className="role hint">Every photo that fits has been used, and none is used twice. Please choose a new one.</p>
      {chosen && !own && <div className="portraits"><img src={chosen} alt="The new photo" width={60} height={60} /></div>}
      <label htmlFor="agent-photo">Photo</label>
      <input id="agent-photo" type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => { const file = e.target.files?.[0]; if (file) void upload(file) }} />
      <small>JPEG, PNG or WebP, up to 2 MB</small>
      {error && <p className="error" role="alert">{error}</p>}
      </>}
    </>
  )
}
