import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import type { FastifyInstance, FastifyReply } from 'fastify'
import { z } from 'zod'
import { isChat } from '../shared/chat.ts'
import { isManIn } from '../shared/portraits.ts'
import { COORDINATOR, isSameRole, SHARED_LIAISON } from '../shared/roles.ts'
import type { Assignment, MeetingPlace, Obstacle, Person } from '../shared/types.ts'
import { groupOfPlace, groupPlace } from '../shared/groups.ts'
import { groupDir, liaisonOf } from './groups.ts'
import { COORDINATION, coordinationDir, projectsOf } from './config.ts'
import { folderOfProject, placeIn, realPath } from './projectFolders.ts'
import type { ProjectPlace } from './projectFolders.ts'
import { createTerminalMeetings, forget } from './terminalCandidates.ts'
import { freshCommand, quote } from './roleCheck.ts'
import type { Briefing } from './briefing.ts'
import type { Collector } from './collector.ts'
import type { Employer } from './employ.ts'
import { isGuest, setGuests } from './meeting.ts'
import type { Meetings } from './meeting.ts'
import type { Outbox } from './outbox.ts'
import type { NewStart } from './rolesInUse.ts'
import { employCandidate, problemOfLead, saveCandidate } from './roster.ts'
import type { Store } from './store.ts'

/** How often to look for what is left of a failed start, and when to give up. */
const SWEEP_EVERY_MS = 2000
const GIVE_UP_AFTER_MS = 10 * 60 * 1000
const FIRST_TASK = 'You’re employed. Welcome to the team! Your assignment is below. Please start with it now, and tell me here when you need something or have a result.'

interface Schemas { person: z.ZodType<{ name: string; role: string; photo: string }>; assignment: z.ZodType<Assignment> }
interface Deps {
  store: Store; collector: Collector; outbox: Outbox; employer: Employer; schemas: Schemas
  /** Why nobody can get this name or photo. */
  problemWith: (person: { name: string; role: string; photo: string }) => string | null
  briefing?: Pick<Briefing, 'begin' | 'look'> | undefined
  meetings?: Pick<Meetings, 'look'> | undefined
}

const refuse = (reply: FastifyReply, status: number, obstacle: Obstacle | string) =>
  reply.code(status).send(typeof obstacle === 'string' ? { message: obstacle } : { message: obstacle.reason, ...(obstacle.ways.length > 0 && { obstacle }) })

/** People the user talks with before they are employed. */
export function addCandidates(app: FastifyInstance, { store, collector, outbox, employer, schemas, problemWith, briefing, meetings }: Deps): void {
  const starting = new Map<string, Promise<Person | Obstacle>>()
  /** Names and photos that are being given away. */
  const reserved = new Map<string, { name: string; photo: string; succeeds?: string | undefined }>()
  /** Whose session is being started now. */
  const underWay = new Set<string>()
  const { busy } = employer
  const find = (id: string) => store.people().find((p) => p.id === id && p.candidate)
  const pathOf = (project: string) => folderOfProject(store, project)
  const inTerminal = createTerminalMeetings({ store, collector })
  /** What someone may read besides the folder of their session. */
  const foldersFrom = (covers: string[], addDir?: string) => [...(addDir ? [addDir] : []), ...covers.flatMap((c) => pathOf(c) ?? [])]
  const roleIn = (path: string, role: string, folder?: string) => collector.rolesForNew(path, folder).find((r) => r.name === role)
  const show = async () => {
    collector.peopleChanged()
    await collector.refreshStates()
  }

  /** A failed or interrupted start may have left a session, which would count as a colleague's. */
  const sweep = async (): Promise<void> => {
    for (const { person, name, path, at, before } of store.attempts()) {
      if ([...underWay].some((n) => n.toLowerCase() === name.toLowerCase())) continue
      const ended = await employer.endLeftovers({ name, path }, (id) => before.includes(id) || store.startedWith(id) !== undefined)
      if (ended.length > 0) {
        store.transaction(() => ended.forEach((session) => {
          store.giveSession({ session, person, tool: 'claude', path })
          store.retire(session)
        }))
        collector.peopleChanged()
      }
      if (ended.length > 0 || Date.now() - Date.parse(at) > GIVE_UP_AFTER_MS) store.endAttempt(person)
    }
  }
  const attempting = async <T>(person: string, name: string, path: string, work: () => Promise<T>): Promise<T> => {
    await sweep().catch((error) => console.error(error))
    underWay.add(name)
    try {
      // What an earlier try has left isn't something that was there before.
      const before = store.attempts().find((a) => a.person === person)?.before ?? await employer.sessionsNamed(name)
      store.setAttempt({ person, name, path, at: new Date().toISOString(), before })
      return await work()
    } finally {
      underWay.delete(name)
      await sweep().catch((error) => console.error(error))
    }
  }
  let timer: NodeJS.Timeout | undefined
  const sweepLater = () => {
    timer = setTimeout(() => void sweep().catch((error) => console.error(error)).finally(sweepLater), SWEEP_EVERY_MS)
    timer.unref()
  }
  app.addHook('onReady', async () => {
    await sweep().catch((error) => console.error(error))
    sweepLater()
  })
  app.addHook('onClose', async () => clearTimeout(timer))

  /** Someone in Claude Code whose history is gone, and whom nobody is about to follow. */
  const lostOne = (id: string): Person | undefined => (collector.states().some((s) => s.personId === id && s.canMeetSuccessor) ? store.people().find((p) => p.id === id) : undefined)
  type Newcomer = { name: string; role: string; photo: string; project: string; succession: { person: string; isMan: boolean } | null }
  const meet = (id: string, { project, succession, ...person }: Newcomer, { folder, addDir, agent, readingTools }: NewStart, covers: string[]): Promise<Person | Obstacle> => attempting(id, person.name, folder, async () => {
    const started = await employer.meet({ name: person.name, path: folder, addDirs: foldersFrom(covers, addDir), agent, tools: readingTools })
    if (!started.ok) return started.obstacle
    try {
      store.transaction(() => {
        saveCandidate(store, { ...person, id, repo: project, path: folder, agent, tool: 'claude', sessions: [] }, { session: started.sessionId, folder, succession })
        if (covers.length > 0) store.setCovers(id, covers)
        store.saveConversation({ id: randomUUID(), name: person.name, members: [id], updates: 'none' })
      })
    } catch (error) {
      await employer.stop(started.sessionId)
      throw error
    }
    await show()
    return find(id)!
  })

  /** A folder counts more than the name: it may be a project EverTower doesn't know yet. */
  const placeOf = ({ project, folder }: { project?: string | undefined; folder?: string | undefined }): ProjectPlace | string => {
    if (folder) return placeIn(store, folder)
    const path = pathOf(project ?? '')
    return path ? { project: project!, path } : 'Unknown project'
  }
  const wherever = { project: z.string().optional(), folder: z.string().max(1000).optional() }
  /** A coordinator works in a folder of its own, everyone else in the project. */
  const inCopilot = (path: string, session: string | null, covers: string[]) => {
    const dir = realPath(coordinationDir(store.config()))
    const coordinator = collector.rolesForCopilot(dir, session, foldersFrom(covers))?.find((r) => isSameRole(r.name, COORDINATOR))
    return collector.rolesForCopilot(path, session, [])?.map((r) => (coordinator && isSameRole(r.name, COORDINATOR) ? { ...coordinator, ...(coordinator.command && { command: `mkdir -p ${quote(dir)} && ${coordinator.command}` }) } : r))
  }
  app.get('/api/candidates/roles', (request, reply) => {
    const { tool, session, covers, ...where } = z.object({ ...wherever, tool: z.enum(['claude', 'pi', 'copilot']).default('claude'), /** An open one in pi or Copilot. */ session: z.string().optional(), /** The projects of a coordinator, whose folders are part of the command for Copilot. */ covers: z.union([z.string().transform((c) => [c]), z.array(z.string()).max(30)]).default([]) }).parse(request.query)
    const place = placeOf(where)
    if (typeof place === 'string') return refuse(reply, 404, place)
    const roles = tool === 'copilot' ? inCopilot(realPath(place.path), session ?? null, covers) : tool === 'pi' ? collector.rolesForPi(place.path, session ?? null) : collector.rolesForNew(place.path)
    return roles ? reply.header('cache-control', 'no-store').send(roles) : refuse(reply, 404, 'This session is closed')
  })
  app.get('/api/candidates/place', (request, reply) => {
    const { coordinator, ...where } = z.object({ ...wherever, coordinator: z.literal('yes').optional() }).parse(request.query)
    const dir = coordinationDir(store.config())
    const place = coordinator ? { project: COORDINATION, path: dir } : placeOf(where)
    if (typeof place === 'string') return refuse(reply, 400, place)
    return reply.header('cache-control', 'no-store').send({ project: place.project, path: realPath(place.path), command: `${coordinator ? `mkdir -p ${quote(realPath(dir))} && ` : ''}${freshCommand('pi', realPath(place.path))}` } satisfies MeetingPlace)
  })
  const guestList = z.array(z.string()).max(30).transform((ids) => [...new Set(ids)])
  const areGuests = (ids: string[]) => ids.every((id) => store.people().some((p) => p.id === id && isGuest(p)))
  app.post('/api/candidates', async (request, reply) => {
    const { guests } = z.object({ /** Colleagues who introduce the work. */ guests: guestList.default([]) }).parse(request.body)
    if (!areGuests(guests)) return refuse(reply, 400, 'Only colleagues can introduce the work')
    const { id, succeeds, isMan: said, covers: chosen, group: groupId, tool, sessionId, print, ...where } = z.object({ id: z.uuid(), ...wherever, tool: z.enum(['claude', 'pi', 'copilot']).default('claude'), /** Only in pi and Copilot, where the user has opened the session. */ sessionId: z.string().optional(), /** The version of the role that the page showed. */ print: z.string().optional(), succeeds: z.string().optional(), /** Only needed when no photo tells. */ isMan: z.boolean().optional(), /** Only for a coordinator. */ covers: z.array(z.string()).max(30).default([]), /** Only for a shared liaison: its connected projects. */ group: z.string().optional() }).parse(request.body)
    const known = find(id)
    if (known) return reply.code(201).send(known)
    const person = schemas.person.parse(request.body)
    const isCoordinator = isSameRole(person.role, COORDINATOR)
    const isShared = isSameRole(person.role, SHARED_LIAISON)
    const group = isShared ? store.groups().find((g) => g.id === (groupId ?? groupOfPlace(store.people().find((p) => p.id === succeeds)?.repo ?? ''))) : undefined
    if (isShared && !group) return refuse(reply, 400, 'Open “Connected projects” to add a shared liaison')
    const current = group && liaisonOf(store, group.id)
    if (current && current.id !== succeeds) return refuse(reply, 409, `${current.name} is already the shared liaison of this group`)
    const covers = group ? group.projects : isCoordinator ? [...new Set(succeeds === undefined ? chosen : store.covers(succeeds))] : []
    if (isCoordinator && covers.length === 0) return refuse(reply, 400, 'Choose at least one project for the coordinator')
    const projects = projectsOf(store.config())
    if (covers.some((c) => !projects.includes(c) || !pathOf(c))) return refuse(reply, 404, 'Unknown project')
    const place = group ? { project: groupPlace(group.id), path: groupDir(store.config(), group.id) } : isCoordinator ? { project: COORDINATION, path: coordinationDir(store.config()) } : placeOf(where)
    if (typeof place === 'string') return refuse(reply, 404, place)
    const { project, path } = place
    if (group || isCoordinator) mkdirSync(path, { recursive: true, mode: 0o700 })
    const session = tool !== 'claude' ? inTerminal.sessionFor({ tool, dirs: foldersFrom(covers), sessionId, path, role: person.role, print }) : null
    if (session && 'reason' in session) return refuse(reply, 409, session)
    const role = session ? null : roleIn(path, person.role)
    if (role === undefined) return refuse(reply, 400, 'Unknown role')
    if (role?.obstacle) return refuse(reply, 409, role.obstacle)
    const taken = problemOfLead(store, project, person.role, [succeeds])
    if (taken) return refuse(reply, 409, taken)
    const old = succeeds === undefined ? undefined : lostOne(succeeds)
    if (succeeds !== undefined && (!old || old.repo !== project || !isSameRole(old.role, person.role))) return refuse(reply, 409, 'Nobody can take over from this person like this')
    if (old && !starting.has(id) && (store.people().some((p) => p.succeeds === old.id) || [...reserved.values()].some((r) => r.succeeds === old.id))) return refuse(reply, 409, `You are already meeting a successor of ${old.name}`)
    const isMan = old && (isManIn(old.photo) ?? store.isMan(old.id) ?? said)
    if (old && isMan === undefined) return refuse(reply, 400, `Please say whether ${old.name} is a man or a woman`)
    if (old && (isManIn(person.photo) ?? isMan) !== isMan) return refuse(reply, 400, `Please choose the photo of a ${isMan ? 'man' : 'woman'}, like ${old.name}`)
    const isTaken = [...reserved.values()].some((r) => r.name.toLowerCase() === person.name.toLowerCase() || r.photo === person.photo)
    const problem = starting.has(id) ? null : isTaken ? 'Someone with this name or photo is just being started.' : problemWith(person)
    if (problem) return refuse(reply, 409, problem)
    reserved.set(id, { ...person, succeeds })
    const newcomer = { ...person, project, succession: old && isMan !== undefined ? { person: old.id, isMan } : null }
    const start = async () => {
      if (!session) return meet(id, newcomer, role!, covers)
      const obstacle = await inTerminal.meet({ id, ...newcomer }, session, covers)
      return obstacle ?? find(id)!
    }
    const work = starting.get(id) ?? start().finally(() => { starting.delete(id); reserved.delete(id) })
    starting.set(id, work)
    const result = await work
    if ('reason' in result) return refuse(reply, 409, result)
    if (guests.length > 0) {
      store.transaction(() => setGuests(store, result, guests))
      collector.peopleChanged()
      meetings?.look()
    }
    return reply.code(201).send(result)
  })
  app.put<{ Params: { id: string } }>('/api/candidates/:id/guests', (request, reply) => {
    const { people } = z.object({ people: guestList }).parse(request.body)
    const person = find(request.params.id)
    if (!person) return refuse(reply, 404, 'This candidate no longer exists')
    if (busy.has(person.id)) return refuse(reply, 409, 'This candidate is just being employed or ended')
    if (!areGuests(people)) return refuse(reply, 400, 'Only colleagues can introduce the work')
    store.transaction(() => setGuests(store, person, people))
    collector.peopleChanged()
    meetings?.look()
    return reply.code(204).send()
  })

  const once = async (id: string, reply: FastifyReply, work: (person: Person, sessionId: string) => Promise<unknown>) => {
    const person = find(id)
    const sessionId = store.sessionOfCandidate(id)
    if (!person || !sessionId) return refuse(reply, 404, 'This candidate no longer exists')
    if (busy.has(id)) return refuse(reply, 409, 'This is already happening')
    if (store.unreadOutgoing(id).some((o) => o.state === 'sending')) return refuse(reply, 409, 'Your last message is still on its way. Try again in a moment.')
    busy.add(id)
    try {
      return await work(person, sessionId)
    } finally {
      busy.delete(id)
    }
  }
  app.post<{ Params: { id: string } }>('/api/candidates/:id/employ', (request, reply) => once(request.params.id, reply, async (person, old) => {
    const { id, assignment, print, briefers } = z.object({ id: z.uuid(), /** The colleagues who brief a new coordinator, as the page showed them. */ briefers: z.array(z.string()).max(100).default([]), assignment: schemas.assignment, /** Only in pi: the version of the role that the page showed. */ print: z.string().optional() }).parse(request.body)
    if (!assignment.text) return refuse(reply, 400, 'Please write an assignment')
    if (person.tool) {
      const before = person.succeeds === undefined ? undefined : lostOne(person.succeeds)
      const takesOver = before ? { person: before, theirs: collector.sessionsOf(before.id) } : null
      const obstacle = person.tool === 'pi' ? inTerminal.employ(person, old, assignment, print, takesOver) : await inTerminal.employInCopilot(person, old, assignment, takesOver)
      if (obstacle) return refuse(reply, 409, obstacle)
      return begin(person, id, briefers, reply)
    }
    const path = pathOf(person.repo)
    // An auditor from before 098 already talks in EverTower's folder, and goes on there.
    const elsewhere = store.config().people.find((p) => p.id === person.id)?.worksFrom
    const role = path === undefined ? undefined : roleIn(path, person.role, elsewhere && pathOf(elsewhere))
    if (!path || !role) return refuse(reply, 409, 'The project or the role of this candidate no longer exists')
    if (role.obstacle) return refuse(reply, 409, role.obstacle)
    const { folder, addDir, agent } = role
    const obstacle = await attempting(person.id, person.name, folder, async (): Promise<Obstacle | null> => {
      const started = await employer.employ({ sessionId: old, name: person.name, path: folder, addDirs: foldersFrom(store.covers(person.id), addDir), agent })
      if (!started.ok) return started.obstacle
      try {
        const others = collector.sessionsWithAgent({ sessionId: started.sessionId, path: folder, agent, tool: 'claude' })
        const before = person.succeeds === undefined ? undefined : lostOne(person.succeeds)
        employCandidate(store, person, { old, sessionId: started.sessionId, path: folder, agent }, assignment, others, before ? { person: before, theirs: collector.sessionsOf(before.id) } : null)
      } catch (error) {
        await employer.stop(started.sessionId)
        throw error
      }
      return null
    })
    return obstacle ? refuse(reply, 409, obstacle) : begin(person, id, briefers, reply)
  }))
  /** They have their whole role now, and hear about their assignment. */
  const begin = async (person: Person, id: string, briefers: string[], reply: FastifyReply) => {
    await show()
    const chat = store.conversations().find((c) => isChat(c) && c.members.length === 1 && c.members[0] === person.id)?.id
    const session = collector.states().find((s) => s.personId === person.id)?.sessions[0] ?? person.name
    const announced = briefing?.begin(person.id, briefers)
    const task = { text: announced ? `${FIRST_TASK}\n\n${announced}` : FIRST_TASK, urgent: false, answers: null, ...(chat && { chat }) }
    busy.delete(person.id)
    // They are employed, whether or not this arrives. The conversation shows it.
    try {
      outbox.send({ id, to: [{ personId: person.id, session }], ...task }).catch((error) => console.error(error))
    } catch (error) {
      store.addOutgoing({ id: `${id}:${person.id}`, at: new Date().toISOString(), to: person.id, session, ...task, state: 'failed', reason: error instanceof Error ? error.message : String(error), msgId: null })
      collector.outgoingChanged()
    }
    briefing?.look()
    return reply.send({})
  }
  app.delete<{ Params: { id: string } }>('/api/candidates/:id', (request, reply) => once(request.params.id, reply, async (person, sessionId) => {
    await sweep().catch((error) => console.error(error))
    // A session in pi or Copilot is the user's, and stays open in its terminal.
    const obstacle = person.tool ? inTerminal.problemOfEnding(person) : await employer.stop(sessionId)
    if (obstacle) return refuse(reply, 409, obstacle)
    forget(store, person.id)
    await show()
    return reply.code(204).send()
  }))
}
