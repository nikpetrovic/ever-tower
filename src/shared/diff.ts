export interface ChangedLine { added: boolean; text: string }

/** Above this, comparing takes too long. */
const MOST_PAIRS = 4_000_000

/** The lines that went and came, in the order of the text. Lines that stayed are left out. */
export function changedLines(before: string, after: string): ChangedLine[] {
  const a = before === '' ? [] : before.split('\n')
  const b = after === '' ? [] : after.split('\n')
  const gone = (text: string): ChangedLine => ({ added: false, text })
  const come = (text: string): ChangedLine => ({ added: true, text })
  if (a.length * b.length > MOST_PAIRS) return [...a.map(gone), ...b.map(come)]
  // common[i][j]: how many lines the rest of both texts have in common, from line i and j on.
  const common = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1))
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) common[i]![j] = a[i] === b[j] ? common[i + 1]![j + 1]! + 1 : Math.max(common[i + 1]![j]!, common[i]![j + 1]!)
  }
  const changes: ChangedLine[] = []
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { i++; j++ }
    else if (i < a.length && (j === b.length || common[i + 1]![j]! >= common[i]![j + 1]!)) changes.push(gone(a[i++]!))
    else changes.push(come(b[j++]!))
  }
  return changes
}
