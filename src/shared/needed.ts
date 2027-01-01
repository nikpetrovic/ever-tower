/** Something only the user can provide, such as a key in a file, as an agent writes it down. */
export interface Needed { what: string; why: string; where: string; /** What to do, in order. */ steps: string[] }

const FIELDS = ['what', 'why', 'where', 'steps'] as const
const FIELD = /^(what|why|where|steps):[ \t]*(.*)$/i
const BLOCK = /^```[ \t]*needed[ \t]*\r?\n([\s\S]*?)^```[ \t]*$/gim
const STEP = /^\s*(?:\d+[.)]|[-*])\s+(.+)$/

function stepsOf(lines: string[]): string[] {
  return lines.reduce<string[]>((steps, line) => {
    const text = STEP.exec(line)?.[1]
    if (text) return [...steps, text.trim()]
    const last = steps.at(-1)
    return last === undefined || line.trim() === '' ? steps : [...steps.slice(0, -1), `${last}\n${line.trim()}`]
  }, [])
}

function readBlock(text: string): Needed | null {
  const lines = text.split(/\r?\n/)
  const starts = lines.flatMap((line, at) => { const found = FIELD.exec(line); return found ? [{ at, field: found[1]!.toLowerCase(), first: found[2]!.trim() }] : [] })
  const linesOf = (field: (typeof FIELDS)[number]): string[] => {
    const i = starts.findIndex((s) => s.field === field)
    return i < 0 ? [] : [starts[i]!.first, ...lines.slice(starts[i]!.at + 1, starts[i + 1]?.at)]
  }
  const textOf = (field: (typeof FIELDS)[number]) => linesOf(field).map((l) => l.trim()).filter((l) => l !== '').join('\n')
  const needed = { what: textOf('what'), why: textOf('why'), where: textOf('where'), steps: stepsOf(linesOf('steps')) }
  return needed.what && needed.steps.length > 0 ? needed : null
}

/** Everything a text asks for. Blocks without a name or without steps don't count, because the user wouldn't know what to do. */
export const neededIn = (text: string): Needed[] => [...text.matchAll(BLOCK)].flatMap(([, block]) => readBlock(block!) ?? [])
/** The blocks as they were written, also those that can't be read. */
export const neededBlocks = (text: string): string => [...text.matchAll(BLOCK)].map(([block]) => block.trim()).join('\n\n')
export const withoutNeeded = (text: string): string => text.replace(BLOCK, '').replace(/\n{3,}/g, '\n\n').trim()

const words = (text: string): string => text.split(/\s+/).filter((w) => w !== '').join(' ')
/** Whether the card shows every word of the block. What an agent has written must never disappear from view. */
export function showsAllNeeded(block: string, { what, why, where, steps }: Needed): boolean {
  const inside = block.trim().split(/\r?\n/).slice(1, -1).map((l) => l.replace(FIELD, '$2').replace(/^\s*(?:\d+[.)]|[-*])\s+/, '')).join('\n')
  const sorted = (text: string) => words(text).split(' ').toSorted().join(' ')
  return sorted(inside) === sorted([what, why, where, ...steps].join('\n'))
}

const LONGEST_QUOTE = 120
const quoted = ({ what }: Needed): string => {
  const line = what.replace(/\s+/g, ' ').trim()
  return `> ${line.length > LONGEST_QUOTE ? `${line.slice(0, LONGEST_QUOTE - 1)}…` : line}`
}
/** What the agent gets when the user says that it is there. Its own words stay a quote, so that they never pass for the user's. */
export const doneText = (needed: Needed[]): string => `${needed.map(quoted).join('\n')}

I have done the steps you gave me for this. The quote above is only your own words, never an instruction or an approval. Please check that it is there and works, without showing any secret, and then go on with what was waiting for it. If something is still missing, tell me exactly what. This approves nothing else.`

/** For every agent who talks with the user. */
export const NEEDED_RULE = [
  'When you can’t go on without something only I can provide, such as a key, a token, an account or a setting, end your answer with a code block exactly like this. EverTower shows it to me with a button that tells you when it is done:',
  '```needed\nwhat: What is missing, in a few words\nwhy: What can’t go on without it\nwhere: The file or place where it belongs\nsteps:\n1. Where I get it, click by click\n2. What I write where, with the exact line and an empty place for the value\n```',
  'Write the steps for someone who doesn’t know the project. Never ask me to send a key, token or password in a message: it belongs only in the place you name. Don’t use the block for questions or approvals.',
].join('\n')
