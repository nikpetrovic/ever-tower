import type { TaskStep } from './steps.ts'
import type { WrittenTask } from './tasks.ts'

const words = (text: string): string[] => text.split(/\s+/).filter((w) => w !== '')
/** The lines inside a block, without the signs around it. */
const inside = (block: string): string => block.trim().split(/\r?\n/).slice(1, -1).join('\n')

/** Whether every word of a block is among those shown, as often as it was written. */
function hasAll(source: string, shown: string[]): boolean {
  const left = new Map<string, number>()
  for (const w of shown.flatMap(words)) left.set(w, (left.get(w) ?? 0) + 1)
  return words(source).every((w) => {
    const count = left.get(w) ?? 0
    left.set(w, count - 1)
    return count > 0
  })
}

const LABEL = /^(?:project|title|goal|not included|done when|request|after):[ \t]*(?:[|>][+-]?[ \t]*$)?/gim
/** Whether a card shows all that is written in the block. What an agent has written must never disappear from view. */
export const showsWholeTask = (block: string, t: WrittenTask): boolean =>
  hasAll(inside(block).replace(/^show me first:[ \t]*(?:yes|no)[ \t]*$/gim, '').replace(LABEL, '').replace(/^\s*[-*]\s+/gm, ''), [t.project, t.title, t.goal, t.notIncluded, t.doneWhen, t.request ?? '', ...(t.after ?? [])])
export const showsAllSteps = (block: string, steps: TaskStep[]): boolean =>
  hasAll(inside(block).replace(/^\s*(?:[-*]\s+|\d+[.)]\s+)?\[[ xX>]\]\s+/gm, ''), steps.map((s) => s.text))
