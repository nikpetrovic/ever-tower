import type { Item, Obstacle, Outgoing, Party, RunningAgent, SessionChoices, TowerState } from '../src/shared/types.ts'
import { DEFAULT_ROLES } from '../src/shared/roles.ts'
import { testConfig } from './config.ts'

export const person = (personId: string): Party => ({ type: 'person', personId })
let n = 0
export const item = (o: Partial<Omit<Item, 'from' | 'to'>> & { from?: string | Party; to?: string | Party | null } = {}): Item => {
  const { from = 'admin-liaison', to = 'news-liaison', ...rest } = o
  const party = (p: string | Party) => (typeof p === 'string' ? person(p) : p)
  return {
    id: `i${++n}`, kind: 'cross', via: 'message', at: '2026-01-02T10:00:00.000Z', dateOnly: false, from: party(from), to: to === null ? null : party(to),
    text: 'Hello', summary: null, delivery: 'confirmed', edited: false, forYou: null, outgoing: null, ...rest,
  }
}
export const update = (from: string, text: string, at?: string) => item({ from, to: null, kind: 'update', via: 'recap', delivery: null, text, ...(at && { at }) })
export const noteToYou = (from: string, text = 'Decide') => item({ from, to: { type: 'you' }, kind: 'within', via: 'note', delivery: null, text })
export const closing = (from: string, text: string, o: Partial<Omit<Item, 'from' | 'to'>> = {}) =>
  item({ from, to: { type: 'you' }, kind: 'closing', via: 'closing', delivery: null, text, sessionId: `${from}-session`, ...o })
export const reply = (to: string, text = 'Yes', outgoing: Partial<Outgoing> = {}) =>
  item({ from: { type: 'you' }, to, kind: 'within', via: 'reply', delivery: null, text, outgoing: { state: 'sent', reason: null, urgent: false, answers: null, ...outgoing } })

/** What the server says about an open session. Everything is possible, except the roles in `blocked`. */
export const choicesFor = (agent: RunningAgent, blocked: Record<string, Obstacle> = {}, o: Partial<SessionChoices> = {}): SessionChoices =>
  ({ agent, owner: null, returning: [], successors: [], roles: DEFAULT_ROLES.map(({ name, description }) => ({ name, description, obstacle: blocked[name] ?? null })), ...o })

export const towerState = (o: Partial<TowerState> = {}): TowerState => ({
  people: testConfig.people,
  states: testConfig.people.map((p) => ({ personId: p.id, status: 'idle', sessions: [] })),
  conversations: [
    { id: 'everything', name: 'Everything', members: 'all', updates: 'with' },
    { id: 'liaisons', name: 'Liaisons', members: ['admin-liaison', 'news-liaison'], updates: 'none' },
    { id: 'updates', name: 'Worker updates', members: ['admin-worker', 'news-worker'], updates: 'only' },
  ],
  running: [], roles: DEFAULT_ROLES, projects: testConfig.repos.map((r) => r.name), items: [], warnings: [], yourPhoto: null, usedPhotos: testConfig.people.map((p) => p.photo), ...o,
})
