import { useStored } from './useStored.ts'

/** Next to the menu there is room for the messages and for the panel on the right in its normal width. Also in styles.css, for when the window itself gets smaller. */
export const MENU = { standard: 290, min: 200, most: 520, roomForTheRest: 764 }
const KEY = 'menuWidth'
const parse = (stored: string | null) => Number.parseInt(stored ?? '', 10) || MENU.standard

export const widestMenu = () => Math.min(MENU.most, window.innerWidth - MENU.roomForTheRest)
/** The visible width, for what stands next to the menu. */
export const menuWidth = () => Math.min(parse(localStorage.getItem(KEY)), Math.max(MENU.min, widestMenu()))

/** The width of the menu, which the browser remembers. */
export function useMenuWidth(): [number, (width: number) => void] {
  const [stored, setStored] = useStored(KEY, String(MENU.standard))
  return [parse(stored), (width) => setStored(String(width))]
}
