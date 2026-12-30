import { useState } from 'react'
import { uploadPhoto } from './api.ts'
import type { Created } from './useCreated.ts'

export interface Choosable { photo: string; label: string }

interface Props { photos: Choosable[]; /** None of them is free. */ needsNew: boolean; chosen: string | null; onChoose: (photo: string) => void; created: Created }

/** Has new people created, on request. When that isn't possible, everything else goes on as before. */
function NewPhotos({ created: { canCreate, making, problem, create } }: { created: Created }) {
  if (making) return <p className="role hint" role="status">Creating new photos… {making.done} of {making.total} done. This takes a few minutes, and you can go on meanwhile.</p>
  if (!canCreate) return <p className="role hint">EverTower can’t create new photos here, because that needs GitHub Copilot. You can use these, or your own.</p>
  return (
    <>
      {problem && <p className="role hint" role="status">New photos couldn’t be created. {problem} You can use the ones here, or your own.</p>}
      <p className="role hint"><button type="button" className="new-agents" onClick={create}>{problem ? 'Try again' : 'Create new photos'}</button> Six invented people. Uses AI credits of your GitHub Copilot.</p>
    </>
  )
}

/** Only photos nobody has ever had. The user can always bring one. */
export function PhotoChoice({ photos, needsNew, chosen, onChoose, created }: Props) {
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
      {needsNew && <p className="role hint">Every photo that fits has been used, and none is used twice. Please choose a new one.</p>}
      <NewPhotos created={created} />
      {isOwn && <div className="portraits"><img src={chosen} alt="The new photo" width={60} height={60} /></div>}
      <label htmlFor="agent-photo">{needsNew ? 'Photo' : 'Your own photo'}</label>
      <input id="agent-photo" type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => { const file = e.target.files?.[0]; if (file) void upload(file) }} />
      <small>JPEG, PNG or WebP, up to 2 MB</small>
      {error && <p className="error" role="alert">{error}</p>}
    </>
  )
}
