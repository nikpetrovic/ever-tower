import { randomUUID } from 'node:crypto'
import { isChat } from '../shared/chat.ts'
import { TOOL_NAMES } from '../shared/tools.ts'
import type { OtherTool } from '../shared/tools.ts'
import type { Assignment, Obstacle, Person } from '../shared/types.ts'
import { printOf } from './agentFiles.ts'
import type { Collector } from './collector.ts'
import { realPath } from './projectFolders.ts'
import { employCandidate, saveCandidate } from './roster.ts'
import type { Found, OwnedSession } from './roster.ts'
import { setGuests } from './meeting.ts'
import type { Store } from './store.ts'

const only = (reason: string): Obstacle => ({ reason, ways: [] })
const CHANGED = only('The file of this role has changed. Look at what it allows, then try again.')

/** Nothing of a candidate stays, apart from their session, which is nobody's then. */
export function forget(store: Store, id: string): void {
  store.transaction(() => {
    setGuests(store, { id }, [])
    store.conversations().filter((c) => isChat(c) && c.members.length === 1 && c.members[0] === id).forEach((c) => store.deleteConversation(c.id))
    store.forgetCandidate(id)
  })
}

type Before = { person: Person; theirs: OwnedSession[] } | null
interface Meeting { found: Found; print: string | null }
interface Newcomer { id: string; name: string; role: string; photo: string; project: string; succession: { person: string; isMan: boolean } | null }

/** Candidates in a session of pi or Copilot that the user has opened in a terminal. EverTower never starts or ends one. */
export function createTerminalMeetings({ store, collector }: { store: Store; collector: Collector }) {
  const stateOf = (id: string) => collector.states().find((s) => s.personId === id)
  return {
    /** The session someone new can be met in, or why not. */
    sessionFor({ tool, sessionId, path, dirs, role, print }: { tool: OtherTool; sessionId: string | undefined; /** Other folders they read. */ dirs: string[]; path: string; role: string; print: string | undefined }): Meeting | Obstacle {
      const found = sessionId === undefined ? null : collector.findSession(sessionId)
      if (!found || found.tool !== tool) return only(`This ${TOOL_NAMES[tool]} session is closed, or already belongs to someone.`)
      if (realPath(found.path) !== realPath(path)) return only(`This ${TOOL_NAMES[tool]} session is open in another folder: ${found.path}`)
      const before = collector.choicesFor(found.sessionId)?.before
      if (before?.isTheirs) return only(`This was ${before.name}’s session. Open a new one for someone new.`)
      const choice = (tool === 'pi' ? collector.rolesForPi(found.path, found.sessionId) : collector.rolesForCopilot(found.path, found.sessionId, dirs))?.find((r) => r.name === role)
      if (!choice) return only('Unknown role')
      if (choice.obstacle) return choice.obstacle
      return choice.file && choice.file.print !== print ? CHANGED : { found, print: choice.file?.print ?? null }
    },
    /** They count as a candidate only once the add-on has confirmed that they can't do more than read. */
    async meet({ id, project, succession, ...person }: Newcomer, { found, print }: Meeting, covers: string[]): Promise<Obstacle | null> {
      const { sessionId, path, tool } = found
      store.transaction(() => {
        saveCandidate(store, { ...person, id, repo: project, path, agent: null, tool, sessions: [sessionId] }, { session: sessionId, folder: path, succession })
        if (covers.length > 0) store.setCovers(id, covers)
        store.saveConversation({ id: randomUUID(), name: person.name, members: [id], updates: 'none' })
      })
      collector.peopleChanged()
      const refused = print === null ? null : collector.approveRole(id, print)
      if (!refused) await collector.refreshStates()
      const state = stateOf(id)
      const obstacle = refused ?? state?.roleProblem ?? (state?.consoles?.length ? null : only(`${tool === 'pi' ? 'pi' : 'Copilot'} doesn’t answer. Look whether the session is still open, then try again.`))
      if (!obstacle) return null
      forget(store, id)
      collector.peopleChanged()
      await collector.refreshStates()
      return obstacle
    },
    /** The user has opened the same session again with its whole role. Only what Copilot says about it counts. */
    async employInCopilot(person: Person, sessionId: string, assignment: Assignment, before: Before): Promise<Obstacle | null> {
      await collector.refreshStates()
      const state = stateOf(person.id)
      if (!state || state.toEmploy) return state?.toEmploy ?? only('This candidate no longer exists')
      const path = store.sessionsIn('copilot').find((s) => s.session === sessionId)?.path ?? ''
      employCandidate(store, person, { old: sessionId, sessionId, path, agent: null }, assignment, [], before)
      return null
    },
    /** In the same session, which gets the whole role now. */
    employ(person: Person, sessionId: string, assignment: Assignment, print: string | undefined, before: Before): Obstacle | null {
      const path = store.sessionsIn('pi').find((s) => s.session === sessionId)?.path ?? ''
      const roles = collector.rolesForPi(path, sessionId)
      if (!roles) {
        const restart = stateOf(person.id)?.restart
        return { reason: `The pi session of ${person.name} is closed.`, ways: restart ? [{ title: 'Open it again', steps: [{ text: 'Run this in a terminal, then click “Employ” again.', command: restart }] }] : [] }
      }
      const role = roles.find((r) => r.name === person.role)
      if (!role) return only('The role of this candidate no longer exists')
      if (role.obstacle) return role.obstacle
      if (role.file && role.file.print !== print) return CHANGED
      const approved = store.approvedRole(person.id)
      const refused = role.file && (!approved || printOf(approved.file) !== role.file.print) ? collector.approveRole(person.id, role.file.print) : null
      if (refused) return refused
      employCandidate(store, person, { old: sessionId, sessionId, path, agent: null }, assignment, [], before)
      return null
    },
    /** A pi session gets all its tools back, so it must not be in the middle of something. */
    problemOfEnding: ({ id, name, tool }: Person): Obstacle | null =>
      (tool === 'pi' && stateOf(id)?.status === 'working' ? only(`${name} is still working. Wait for the answer, or stop it with Esc in its terminal.`) : null),
  }
}
