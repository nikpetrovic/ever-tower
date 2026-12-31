import { isSameRole, needsBriefing } from './roles.ts'
import type { Person } from './types.ts'

const names = (all: string[]) => new Intl.ListFormat('en').format(all)

/** Who tells a new coordinator how things stand: whoever works in its projects already. Not auditors and other helpers, whose answers would only cost money. */
export const briefersOf = (person: Person, people: Person[]): Person[] => (needsBriefing(person.role)
  ? people.filter((p) => p.id !== person.id && !p.former && !p.candidate && (person.covers ?? []).includes(p.repo) && (isSameRole(p.role, 'worker') || isSameRole(p.role, 'liaison')))
  : [])

/** What a colleague gets, in the user's name. */
export const askText = ({ name, role, covers = [] }: Pick<Person, 'name' | 'role' | 'covers'>): string => [
  `${name} is new here, as the ${role} for ${names(covers)}. Please brief ${name} in one message with the tool send_message, in at most 15 sentences:`,
  '- what you are working on, and how far it is\n- what was decided, and what was agreed with other projects\n- what is still open\n- what to watch out for',
  'Use what you know, and only read files if you have to. Don’t start or change any work for this, and leave out passwords and keys. If you are in the middle of something, go on with it afterwards. Here, one short sentence is enough: that you have done it, or why you couldn’t.',
].join('\n\n')

/** Added to the first message of the new coordinator. */
export const announceText = (coming: string[], later: string[]): string => [
  coming.length > 0 && `Before you begin: ${names(coming)} will brief you in the next minutes, each with a message of their own. Read them, and only write back if you have to. Wait with proposals until I ask you for your summary.`,
  later.length > 0 && `${names(later)} can’t be reached at the moment, and will brief you later. Don’t wait for that.`,
].filter((t) => t !== false).join(' ')

/** What the coordinator gets when everyone who could has answered. */
export const summaryText = (done: string[], missing: string[]): string => [
  `${names(done)} ${done.length === 1 ? 'has' : 'have'} briefed you.${missing.length > 0 ? ` Still missing: ${names(missing)}. Don’t wait for that, and take it into account when it comes.` : ''}`,
  'That is what your colleagues say, so check in the projects what matters. Then tell me in one short summary what you have understood, and what you still want to know from me. Don’t start anything because of it.',
].join('\n\n')
