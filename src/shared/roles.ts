import type { Role } from './types.ts'

/** In every new database. The first two describe what the agents of ever-admin and ever-news do. */
export const DEFAULT_ROLES: Role[] = [
  { id: 'worker', name: 'worker', description: 'Builds the project: writes code and tests, and opens pull requests. The user talks to it directly. It leaves questions from other projects to the liaison, if there is one.' },
  { id: 'liaison', name: 'liaison', description: 'Handles all communication with other projects, so that the worker isn’t interrupted: answers their questions, reviews their plans, passes on requests and keeps the inbox. Never changes code, and leaves decisions to the user.' },
  { id: 'researcher', name: 'researcher', description: 'Finds and checks information, and sums it up with its sources. Changes nothing in the project.' },
  { id: 'writer', name: 'writer', description: 'Writes and improves texts, such as guides, articles or documentation.' },
  { id: 'reviewer', name: 'reviewer', description: 'Checks the work of others for mistakes and risks, and suggests improvements. Doesn’t change the work itself.' },
]

/** EverTower knows these by name: a worker looks different, and a liaison writes the notes in the inbox. */
export const isFixed = (role: Role): boolean => role.id === 'worker' || role.id === 'liaison'

export const isSameRole = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase()
