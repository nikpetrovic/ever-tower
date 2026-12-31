import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import { removeYourPhoto, saveYourPhoto } from './api.ts'
import { fitted, MAX_ZOOM, moved, sideOf, wholePicture } from './crop.ts'
import type { Crop } from './crop.ts'

/** Enough for every place where it is shown, and far below the server's limit. */
const SAVED_SIZE = 512
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
const STEP = 0.04

interface Picture { image: ImageBitmap; crop: Crop }

function draw(canvas: HTMLCanvasElement, { image, crop }: Picture): void {
  const context = canvas.getContext('2d')
  if (!context) return
  const side = sideOf(image, crop.zoom)
  // For pictures with transparent parts.
  context.fillStyle = '#fff'
  context.fillRect(0, 0, SAVED_SIZE, SAVED_SIZE)
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, crop.x - side / 2, crop.y - side / 2, side, side, 0, 0, SAVED_SIZE, SAVED_SIZE)
}

/** The picture is cut and made small in the browser. Only the result is saved. */
export function YourPhoto({ photo, onSaved }: { photo: string | null; onSaved: () => Promise<void> }) {
  const [picture, setPicture] = useState<Picture | null>(null)
  const [isChanged, setChanged] = useState(false)
  const [isBusy, setBusy] = useState(false)
  const [isSaved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const grip = useRef<{ x: number; y: number } | null>(null)
  /** Only the picture asked for last counts. */
  const latest = useRef(0)

  const open = async (load: () => Promise<Blob>, problem: string): Promise<boolean> => {
    const turn = ++latest.current
    try {
      const image = await createImageBitmap(await load())
      if (turn !== latest.current) return false
      setPicture({ image, crop: wholePicture(image) })
      setError(null)
      return true
    } catch {
      if (turn === latest.current) setError(problem)
      return false
    }
  }
  /** Back to what is saved. */
  const reset = () => {
    latest.current++
    setPicture(null)
    setChanged(false)
    setError(null)
    if (photo) void open(async () => (await fetch(photo)).blob(), 'Your photo couldn’t be opened. Please choose another one.')
  }
  useEffect(() => {
    reset()
    return () => { latest.current++ }
  }, [photo])
  useEffect(() => { if (canvas.current && picture) draw(canvas.current, picture) }, [picture])

  const touch = () => { setChanged(true); setSaved(false) }
  const change = (next: (p: Picture) => Crop) => {
    setPicture((p) => p && { ...p, crop: next(p) })
    touch()
  }
  const choose = async (file: File) => {
    if (await open(async () => file, 'This picture can’t be opened here. Please choose a JPEG, PNG or WebP picture.')) touch()
  }
  const remove = () => {
    latest.current++
    setPicture(null)
    setError(null)
    touch()
  }
  const drag = (e: PointerEvent<HTMLCanvasElement>) => {
    const from = grip.current
    if (!from) return
    const { width } = e.currentTarget.getBoundingClientRect()
    grip.current = { x: e.clientX, y: e.clientY }
    change(({ image, crop }) => moved(image, crop, (e.clientX - from.x) / width, (e.clientY - from.y) / width))
  }
  const press = (e: KeyboardEvent) => {
    const arrow = ARROWS[e.key]
    if (!arrow) return
    e.preventDefault()
    change(({ image, crop }) => moved(image, crop, arrow[0] * STEP, arrow[1] * STEP))
  }
  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      if (picture) {
        const blob = await new Promise<Blob | null>((done) => canvas.current!.toBlob(done, 'image/jpeg', 0.9))
        if (!blob) throw new Error('The picture couldn’t be prepared. Please choose another one.')
        await saveYourPhoto(blob)
      } else await removeYourPhoto()
      await onSaved()
      setChanged(false)
      setSaved(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="your-photo">
      {picture ? (
        <canvas ref={canvas} width={SAVED_SIZE} height={SAVED_SIZE} tabIndex={0} role="img" aria-label="Your photo. Move it with the arrow keys."
          onPointerDown={(e) => { grip.current = { x: e.clientX, y: e.clientY }; e.currentTarget.setPointerCapture(e.pointerId) }}
          onPointerMove={drag} onPointerUp={() => { grip.current = null }} onPointerCancel={() => { grip.current = null }} onKeyDown={press} />
      ) : <span className="face stranger no-photo" aria-hidden="true">Y</span>}
      <div>
        <p className="hint">It’s shown next to your messages, and stays on this computer.{picture && ' Drag it to move it.'}</p>
        {picture && (
          <label className="zoom">Zoom
            <input type="range" min={1} max={MAX_ZOOM} step={0.05} value={picture.crop.zoom} onChange={(e) => { const zoom = Number(e.target.value); change(({ image, crop }) => fitted(image, { ...crop, zoom })) }} />
          </label>
        )}
        <div className="photo-ways">
          <label className="upload">{picture ? 'Choose another picture' : 'Choose a picture'}
            <input type="file" accept="image/jpeg,image/png,image/webp" disabled={isBusy} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void choose(file) }} />
          </label>
          {picture && photo && <button type="button" className="quiet" disabled={isBusy} onClick={remove}>Remove photo</button>}
        </div>
        {!picture && photo && isChanged && <p className="hint" role="status">Your photo is removed when you save.</p>}
        {error && <p className="error" role="alert">{error}</p>}
        {isSaved && !isChanged && <p className="hint" role="status">Saved.</p>}
        {isChanged && (picture || photo) && (
          <div className="photo-save">
            <button type="button" className="primary" disabled={isBusy} onClick={() => void save()}>Save photo</button>
            <button type="button" className="quiet" disabled={isBusy} onClick={reset}>Undo changes</button>
          </div>
        )}
      </div>
    </div>
  )
}
