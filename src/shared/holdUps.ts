import { needsDecision } from './requests.ts'
import type { Task } from './tasks.ts'

/** Why a queue waits: a question for the user, a worker who isn't there, one with something else to do, or another task. */
export type HoldUpKind = 'asking' | 'closed' | 'sessions' | 'role' | 'none' | 'task' | 'busy' | 'before' | 'decision'
/** Where a chain of waiting tasks begins, when the user can do something there. */
export interface Cause { repo: string; text: string; task?: string }
export interface HoldUp { kind: HoldUpKind; text: string; personId?: string; /** The open messages, oldest first. */ questions?: string[]; /** The user has answered all of them, and the worker still has to go on from there. */ isAnswered?: true; cause?: Cause; /** What else has to end before anything starts. */ more?: HoldUp[] }

/** Only the user can end these. The rest ends by itself, or is counted with its task. */
const FOR_USER: readonly HoldUpKind[] = ['asking', 'closed', 'sessions', 'role', 'none']
export const isForUser = (holdUp: HoldUp): boolean => [holdUp, ...(holdUp.more ?? [])].some(({ kind, isAnswered }) => FOR_USER.includes(kind) && !isAnswered)

/** How many things on the Tasks page wait for the user: tasks, and queues that can't go on. */
export const countForUser = (tasks: Task[], holdUps: Record<string, HoldUp>): number =>
  tasks.filter((t) => t.status === 'draft' || t.status === 'needsYou' || needsDecision(t, tasks)).length + Object.values(holdUps).filter(isForUser).length
