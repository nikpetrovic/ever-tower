/** The steps of a task, as its worker writes them down and ticks them off. */
export type StepMark = 'done' | 'now' | 'open'
export interface TaskStep { text: string; mark: StepMark }
export interface Progress {
  steps: TaskStep[]
  /** When the worker last wrote them down. */
  at: string
  /** How many more there are than at the start. The percentage drops then, and the page says why. */
  added: number
}

const MOST_STEPS = 20
const LONGEST_STEP = 160
const MARKS: Record<string, StepMark> = { x: 'done', '>': 'now', ' ': 'open' }
const BLOCK = /^```[ \t]*steps[ \t]*\r?\n([\s\S]*?)^```[ \t]*$/gim
const LINE = /^\s*(?:[-*]\s+|\d+[.)]\s+)?\[([ xX>])\]\s+(.+)$/

/** The last list of steps in a text. Null when there is none. */
export function stepsIn(text: string): TaskStep[] | null {
  const steps = ([...text.matchAll(BLOCK)].at(-1)?.[1] ?? '').split(/\r?\n/).flatMap((line): TaskStep[] => {
    const [, mark, name] = LINE.exec(line) ?? []
    return mark && name ? [{ text: name.trim().slice(0, LONGEST_STEP), mark: MARKS[mark.toLowerCase()]! }] : []
  })
  return steps.length > 0 ? steps.slice(0, MOST_STEPS) : null
}
export const withoutSteps = (text: string): string => text.replace(BLOCK, '').replace(/\n{3,}/g, '\n\n').trim()

export const doneOf = (steps: TaskStep[]): number => steps.filter((s) => s.mark === 'done').length
/** Only from steps that are ticked, never a guess. */
export const percentOf = (steps: TaskStep[]): number => Math.floor((doneOf(steps) / steps.length) * 100)
/** The one the worker is at: what it marked, or else the first that isn't done. */
export const currentStep = (steps: TaskStep[]): TaskStep | undefined => steps.find((s) => s.mark === 'now') ?? steps.find((s) => s.mark === 'open')

/** Goes to the worker with each task. */
export const STEPS_RULE = [
  'Show me how far you are: before you begin, write down your steps in a code block exactly like this, three to eight of them, with the helpers that are due as steps of their own:',
  '```steps\n[x] A step that is done\n[>] The step you are at\n[ ] A step that comes later\n```',
  'Write the whole block again in a short message each time a step is done, while you go on working. Tick only what is really done, and leave out what I have to do myself. EverTower turns it into a progress bar. Leave the block out of your last answer.',
].join('\n')
