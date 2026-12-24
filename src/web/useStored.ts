import { useState } from 'react'

/** Like useState, and remembered by the browser for the next visit. */
export function useStored(key: string, initial: string): [string, (value: string) => void] {
  const [value, setValue] = useState(() => localStorage.getItem(key) ?? initial)
  const store = (next: string) => {
    localStorage.setItem(key, next)
    setValue(next)
  }
  return [value, store]
}
