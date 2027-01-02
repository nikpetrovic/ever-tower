/** Delivers events one after the other. What a listener causes waits until everyone has the current one: otherwise those who come later would get the older state last, and keep it. */
export function inOrder<T>(deliver: (event: T) => void): (event: T) => void {
  const waiting: T[] = []
  let isBusy = false
  return (event) => {
    waiting.push(event)
    if (isBusy) return
    isBusy = true
    try {
      while (waiting.length > 0) deliver(waiting.shift()!)
    } finally {
      isBusy = false
    }
  }
}
