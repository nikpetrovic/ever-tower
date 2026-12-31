/** Which part of a picture is in the circle: its middle, in pixels of the picture, and how much it is enlarged. */
export interface Crop { x: number; y: number; zoom: number }
export interface Size { width: number; height: number }

export const MAX_ZOOM = 4
const between = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high)

/** The side of the square that is shown, in pixels of the picture. */
export const sideOf = ({ width, height }: Size, zoom: number): number => Math.min(width, height) / zoom
export const wholePicture = ({ width, height }: Size): Crop => ({ x: width / 2, y: height / 2, zoom: 1 })
/** The circle is always full: the picture can't be moved out of it. */
export function fitted(size: Size, crop: Crop): Crop {
  const zoom = between(crop.zoom, 1, MAX_ZOOM)
  const half = sideOf(size, zoom) / 2
  return { zoom, x: between(crop.x, half, size.width - half), y: between(crop.y, half, size.height - half) }
}
/** Moves the picture by a part of the circle's width, so to the right means that more of its left side is seen. */
export function moved(size: Size, crop: Crop, right: number, down: number): Crop {
  const side = sideOf(size, crop.zoom)
  return fitted(size, { ...crop, x: crop.x - right * side, y: crop.y - down * side })
}
