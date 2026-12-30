import { useState } from 'react'
import { uploadPhoto } from './api.ts'

export interface Choosable { photo: string; label: string }

interface Props { photos: Choosable[]; /** None of them is free. */ needsNew: boolean; chosen: string | null; onChoose: (photo: string) => void }

/** Only photos nobody has ever had. The user can always bring one. */
export function PhotoChoice({ photos, needsNew, chosen, onChoose }: Props) {
  const [error, setError] = useState<string | null>(null)
  const upload = (file: File) => uploadPhoto(file).then((photo) => { setError(null); onChoose(photo) }).catch((e: Error) => setError(e.message))
  return (
    <div className="photo-choice">
      {photos.length > 0 && <div className="portraits" role="radiogroup" aria-label="Photo">
        {photos.map((p) => (
          <label key={p.photo}>
            <input type="radio" name="photo" aria-label={p.label} checked={p.photo === chosen} onChange={() => onChoose(p.photo)} />
            <img src={p.photo} alt="" width={52} height={52} />
          </label>
        ))}
      </div>}
      {needsNew && <p className="hint">Every photo that fits has been used, and none is used twice. Please choose a new one.</p>}
      <div className="photo-ways">
        <label className="upload">Use your own photo
          <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => { const file = e.target.files?.[0]; if (file) void upload(file) }} />
        </label>
        <small>JPEG, PNG or WebP, up to 2 MB</small>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  )
}
