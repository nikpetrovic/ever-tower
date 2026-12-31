// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { fitted, moved, sideOf, wholePicture } from '../../src/web/crop.ts'
import { YourPhoto } from '../../src/web/YourPhoto.tsx'

const wide = { width: 400, height: 200 }
it('keeps the circle full, however the picture is moved and zoomed', () => {
  const whole = wholePicture(wide)
  expect(whole).toEqual({ x: 200, y: 100, zoom: 1 })
  expect(moved(wide, whole, 0.25, 0.25)).toEqual({ x: 150, y: 100, zoom: 1 })
  expect(moved(wide, whole, 9, 9)).toEqual({ x: 100, y: 100, zoom: 1 })
  const near = fitted(wide, { ...whole, zoom: 2 })
  expect(sideOf(wide, near.zoom)).toBe(100)
  expect(moved(wide, near, -9, -9)).toEqual({ x: 350, y: 150, zoom: 2 })
  expect(fitted(wide, { x: 350, y: 150, zoom: 0 })).toEqual({ x: 300, y: 100, zoom: 1 })
  expect(fitted(wide, { ...whole, zoom: 99 }).zoom).toBe(4)
})

const fetched = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()
const onSaved = vi.fn(async () => {})
const drawImage = vi.fn()
const file = new File(['x'], 'me.png', { type: 'image/png' })
beforeEach(() => {
  fetched.mockReset().mockImplementation(async (_url, init) => (init ? new Response(null, { status: 204 }) : new Response('old')))
  onSaved.mockClear(); drawImage.mockClear()
  vi.stubGlobal('fetch', fetched)
  vi.stubGlobal('createImageBitmap', vi.fn(async () => wide))
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ fillRect: vi.fn(), drawImage } as never)
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(new Blob(['small'], { type: 'image/jpeg' })))
  HTMLCanvasElement.prototype.setPointerCapture = vi.fn()
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })
const show = (photo: string | null) => render(<YourPhoto photo={photo} onSaved={onSaved} />)
const save = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Save photo' })
const nothingToSave = () => expect(screen.queryByRole('button', { name: 'Save photo' })).toBeNull()
const shownFrom = () => drawImage.mock.calls.at(-1)!.slice(1, 5)

it('saves a chosen picture as the user has placed it', async () => {
  show(null)
  nothingToSave()
  await userEvent.upload(screen.getByLabelText('Choose a picture'), file)
  const picture = await screen.findByRole('img', { name: /Your photo/ })
  expect(shownFrom()).toEqual([100, 0, 200, 200])
  fireEvent.keyDown(picture, { key: 'ArrowRight' })
  expect(shownFrom()[0]).toBe(92)
  fireEvent.change(screen.getByRole('slider', { name: 'Zoom' }), { target: { value: '2' } })
  expect(shownFrom()[2]).toBe(100)
  await userEvent.click(save())
  expect(fetched).toHaveBeenCalledWith('/api/you/photo', expect.objectContaining({ method: 'PUT', headers: { 'content-type': 'image/jpeg' } }))
  expect(onSaved).toHaveBeenCalledTimes(1)
  expect((await screen.findByRole('status')).textContent).toBe('Saved.')
  nothingToSave()
})
it('removes the photo only when the user saves', async () => {
  show('/photos/you.png?v=1')
  await userEvent.click(await screen.findByRole('button', { name: 'Remove photo' }))
  expect(screen.getByRole('status').textContent).toContain('when you save')
  expect(fetched.mock.calls.filter(([, init]) => init)).toEqual([])
  await userEvent.click(save())
  expect(fetched).toHaveBeenLastCalledWith('/api/you/photo', { method: 'DELETE' })
})
it('says when a picture can’t be opened or saved, and keeps the picture', async () => {
  show(null)
  vi.mocked(createImageBitmap).mockRejectedValueOnce(new Error('bad'))
  await userEvent.upload(screen.getByLabelText('Choose a picture'), file)
  expect((await screen.findByRole('alert')).textContent).toContain('can’t be opened')
  nothingToSave()
  await userEvent.upload(screen.getByLabelText('Choose a picture'), file)
  await screen.findByRole('img')
  fetched.mockResolvedValueOnce(Response.json({ message: 'Not possible' }, { status: 415 }))
  await userEvent.click(save())
  expect((await screen.findByRole('alert')).textContent).toBe('Not possible')
  expect(save().disabled).toBe(false)
})
it('goes back to the saved photo', async () => {
  show('/photos/you.png?v=1')
  await userEvent.click(await screen.findByRole('button', { name: 'Remove photo' }))
  await userEvent.click(screen.getByRole('button', { name: 'Undo changes' }))
  expect(await screen.findByRole('img', { name: /Your photo/ })).toBeTruthy()
  nothingToSave()
})
