import { FOR_PHONE } from './signal.ts'

/** Agents who can't write files end a result for their colleagues with this and a title. */
export const FOR_TEAM = 'SAVE FOR THE TEAM:'
const LINE = new RegExp(`^[*_# ]*${FOR_TEAM}[*_]*[ \\t]*(.*?)[*_ \\t]*$`, 'gm')
const PHONE = new RegExp(`^[*_# ]*${FOR_PHONE}`, 'gm')
const blank = (code: string) => code.replace(/[^\n]/g, ' ')

/** The result in an answer, and its title. Examples in code don't count. */
export function resultIn(text: string): { title: string; text: string } | null {
  const plain = text.replace(/```[\s\S]*?```/g, blank)
  const line = [...plain.matchAll(LINE)].at(-1)
  const title = line?.[1]?.trim()
  if (!line || !title) return null
  const phone = [...plain.matchAll(PHONE)].at(-1)?.index ?? text.length
  const end = line.index + line[0].length
  const result = (phone < line.index ? text.slice(0, phone) : `${text.slice(0, line.index)}${text.slice(end, phone)}`).trim()
  return result === '' ? null : { title: title.slice(0, 120), text: result }
}
