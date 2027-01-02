import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import Fastify from 'fastify'
import type { FastifyInstance, FastifyReply } from 'fastify'
import { z } from 'zod'
import { toolOf } from '../shared/asks.ts'
import { isChat } from '../shared/chat.ts'
import { TOOLS } from '../shared/tools.ts'
import { hasSignal, SIGNAL } from '../shared/signal.ts'
import { canSuggest } from '../shared/suggest.ts'
import type { Conversation, Role, TowerEvent, TowerState } from '../shared/types.ts'
import { serveFiles } from './files.ts'
import type { Collector } from './collector.ts'
import { isCurrent, repoForPath } from './config.ts'
import type { Config } from './config.ts'
import { addCandidates } from './candidates.ts'
import { projectsToMeetIn } from './projectFolders.ts'
import type { Closer } from './closer.ts'
import type { Employer } from './employ.ts'
import { addSessions } from './sessionRoutes.ts'
import { addStart } from './startRoutes.ts'
import type { Woken } from './wake.ts'
import type { Outbox } from './outbox.ts'
import type { SignalService } from './signal.ts'
import { timingInput } from './signalTiming.ts'
import { IMAGES } from './images.ts'
import { addWorkflows } from './workflowRoutes.ts'
import type { Workflows } from './workflows.ts'
import { projectsOf } from './config.ts'
import { addGroups, groupStates } from './groups.ts'
import type { Queue } from './queue.ts'
import { addQueue } from './queueRoutes.ts'
import type { Adviser } from './advice.ts'
import type { ImportFolder } from './importFolder.ts'
import { addImports } from './importRoutes.ts'
import { createOwnRoles } from './ownRoles.ts'
import type { OwnRoles } from './ownRoles.ts'
import { overlapsClaude, writeRole } from './roleFolders.ts'
import { folderProblem, listFolders, saveFolder, toFolder } from './places.ts'
import type { Places } from './places.ts'
import type { Post } from './post.ts'
import type { Meetings } from './meeting.ts'
import type { Briefing } from './briefing.ts'
import type { Replacements } from './replacements.ts'
import type { Suggester } from './suggest.ts'
import { createdIsMan, fitsRole, isManIn, PORTRAITS } from '../shared/portraits.ts'
import { isFixed, isSameRole, ROLE_ACCESS } from '../shared/roles.ts'
import type { RoleAccess } from '../shared/roles.ts'
import { addPerson, changeRole, problemOfLead, projectName, comesBack, continueIn, succeed } from './roster.ts'
import type { Store } from './store.ts'
import { addTrash, createTrash } from './trash.ts'
import type { Trash } from './trash.ts'

const PAGE_DIR = resolve(import.meta.dirname, '../../dist')
const MAX_TEXT_LENGTH = 10_000
const MAX_PHOTO_BYTES = 2 * 1024 * 1024
const KEEP_ALIVE_MS = 25_000
const CONTENT_POLICY = "default-src 'self'; img-src 'self' blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"

interface Deps { /** Without it, nobody introduces the work to candidates. */ meetings?: Pick<Meetings, 'look'>; /** Without it, no sessions can be closed. */ closer?: Closer; /** Without it, nobody can be started again. */ wake?: (sessionId: string) => Promise<Woken>; /** Without it, nobody can be replaced. */ replacements?: Replacements; config: Config; store: Store; collector: Collector; outbox: Outbox; /** Without them, the page offers none. */ workflows?: Pick<Workflows, 'list'>; /** Without it, there are no tasks. */ queue?: Queue; /** Without them, no workflows can be imported. */ imports?: ImportFolder; adviser?: Adviser; /** Without it, nobody new can be started. */ employer?: Employer; /** Without it, no replies are suggested. */ suggester?: Suggester; /** Without it, the user's phone can't be connected. */ signal?: SignalService; /** Without them, the page doesn't say where EverTower looks. */ places?: Pick<Places, 'list' | 'subscribe'>; /** Without it, nobody briefs a new coordinator. */ briefing?: Pick<Briefing, 'begin' | 'look'>; /** Without it, no messages between agents are passed on. */ post?: Pick<Post, 'state' | 'pause' | 'subscribe' | 'passReply'>; settings?: { file: string; /** Null when only the user can start EverTower again. */ restart: (() => void) | null } }

const name = z.string().trim().min(1, 'Please enter a name').max(80, 'The name is too long')
/** Longer ones would hide the message they come with. */
const assignment = z.object({ topic: z.string().trim().max(60, 'The topic is too long').regex(/^[^\r\n]*$/, 'The topic has to be one line'), text: z.string().trim().max(4000, 'The assignment is too long') })
const refuse = (reply: FastifyReply, status: number, message: string) => reply.code(status).send({ message })

/** Only pages served by ever-tower itself may talk to it, so other websites can't read the messages. */
function addProtection(app: FastifyInstance, config: Config): void {
  app.addHook('onRequest', async (request, reply) => {
    const hosts = [`localhost:${config.port}`, `127.0.0.1:${config.port}`]
    const { host, origin } = request.headers
    const known = host !== undefined && hosts.includes(host) && (origin === undefined || hosts.some((h) => origin === `http://${h}`))
    if (!known) return refuse(reply, 403, 'ever-tower only answers its own page')
    reply.headers({ 'content-security-policy': CONTENT_POLICY, 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' })
  })
}

function addLiveEvents(app: FastifyInstance, sources: { subscribe: (fn: (event: TowerEvent) => void) => () => void }[]): void {
  app.get('/api/events', (_request, reply) => {
    reply.hijack()
    const { raw } = reply
    raw.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
    raw.write(': connected\n')
    const stops = sources.map((s) => s.subscribe((event) => raw.write(`data: ${JSON.stringify(event)}\n\n`)))
    const keepAlive = setInterval(() => raw.write(': still here\n\n'), KEEP_ALIVE_MS)
    raw.on('close', () => {
      stops.forEach((stop) => stop())
      clearInterval(keepAlive)
    })
  })
}

/** Not someone former: nothing about them changes any more. */
const canGetMessages = (store: Store) => (id: string) => store.config().people.some((p) => p.id === id && isCurrent(p))
/** Not a candidate either: they are employed first. */
const isPersonIn = (store: Store) => (id: string) => store.config().people.some((p) => p.id === id && isCurrent(p) && !p.candidate)

function addConversations(app: FastifyInstance, { store, signal }: Deps, trash: Trash): void {
  const isPerson = isPersonIn(store)
  const isMember = (id: string) => isPerson(id) || (id === SIGNAL && signal !== undefined)
  const newConversation = z.object({
    name,
    members: z.array(z.string().refine(isMember, 'Unknown person')).min(1, 'Choose someone for the conversation'),
    updates: z.enum(['none', 'with']),
  })
  const conversationChange = z.object({ name: name.optional(), closed: z.boolean().optional() })
    .refine((c) => c.name !== undefined || c.closed !== undefined, 'Nothing to change')
  const find = (id: string) => store.conversations().find((c) => c.id === id)

  app.post('/api/conversations', (request, reply) => {
    const { members, ...rest } = newConversation.parse(request.body)
    const conversation: Conversation = { id: randomUUID(), ...rest, members: [...new Set(members)] }
    if (hasSignal(conversation)) signal!.joins(conversation)
    store.saveConversation(conversation)
    return reply.code(201).send(conversation)
  })
  app.patch<{ Params: { id: string } }>('/api/conversations/:id', (request, reply) => {
    const conversation = find(request.params.id)
    if (!conversation) return refuse(reply, 404, 'This conversation no longer exists')
    if (conversation.members === 'all') return refuse(reply, 400, 'This conversation can’t be changed')
    const { closed, ...change } = conversationChange.parse(request.body)
    if (closed && !isChat(conversation)) return refuse(reply, 400, 'Only conversations you created can be closed')
    const { closed: before, ...rest } = conversation
    const changed: Conversation = { ...rest, ...(change.name !== undefined && { name: change.name }), ...((closed ?? before) && { closed: true as const }) }
    if (before && closed === false && hasSignal(changed)) {
      const other = signal?.conversation()
      if (other) return refuse(reply, 409, `Signal is in “${other.name}” now. Create a new conversation to move it.`)
      // Without a phone, it joins when one is connected.
      if (signal?.hasPhone()) signal.joins(changed)
    }
    store.saveConversation(changed)
    return reply.send(changed)
  })
  // With Signal in it, it comes back closed: nothing goes to the phone before the user opens it again.
  trash.restores<Conversation>('conversation', (c) => { store.saveConversation(hasSignal(c) ? { ...c, closed: true } : c); return null })
  app.delete<{ Params: { id: string } }>('/api/conversations/:id', (request, reply) => {
    const conversation = find(request.params.id)
    if (conversation && !isChat(conversation)) return refuse(reply, 400, 'Only conversations you created can be deleted')
    if (conversation) {
      store.deleteConversation(conversation.id)
      trash.put({ kind: 'conversation', name: conversation.name }, conversation)
    }
    return reply.code(204).send()
  })
}

const NO_PICTURE = 'Please choose a JPEG, PNG or WebP picture'
const PHOTO_TAKEN = 'This photo is already someone’s, or was. Please choose another one.'
/** Only names EverTower gives itself. */
const UPLOADED = /^\/photos\/[0-9a-f-]{36}\.(?:png|jpg|webp)$/
const NEEDS_MAN = 'A technical role needs a man’s photo'
const isFitting = (photo: string, role: string) => PORTRAITS.every((p) => p.photo !== photo || fitsRole(p, role)) && fitsRole({ isMan: createdIsMan(photo) ?? true }, role)

function addRoles(app: FastifyInstance, { store, collector, config }: Deps, ownRoles: OwnRoles, trash: Trash): void {
  const newRole = z.object({
    name: z.string().trim().min(1, 'Please enter a name').max(40, 'The name is too long'),
    description: z.string().trim().max(500, 'The description is too long'),
  })
  const newText = z.object({ instructions: z.string().trim().min(1).max(20_000, 'The instructions are too long'), access: z.enum(Object.keys(ROLE_ACCESS) as [RoleAccess, ...RoleAccess[]]) })
  /** Saves the instructions as a file, if there are any. Gives the reason when that isn't possible. */
  const saveText = (name: string, description: string, body: unknown): string | null => {
    if (typeof body !== 'object' || body === null || !('instructions' in body)) return null
    const role = newText.parse(body)
    const problem = ownRoles.problemOfNew(name)
    if (problem) return problem
    writeRole(config.rolesDir!, name, description, { instructions: role.instructions, tools: ROLE_ACCESS[role.access].tools })
    return null
  }
  const find = (id: string) => store.roles().find((r) => r.id === id)
  const havingRole = (role: string) => store.people().filter((p) => isCurrent(p) && isSameRole(p.role, role)).map((p) => p.name)
  const isTaken = (role: string, id?: string) => store.roles().some((r) => r.id !== id && isSameRole(r.name, role))

  app.post('/api/roles', (request, reply) => {
    const role = { id: randomUUID(), ...newRole.parse(request.body) }
    if (isTaken(role.name)) return refuse(reply, 409, `The role “${role.name}” exists already`)
    const problem = saveText(role.name, role.description, request.body)
    if (problem) return refuse(reply, 409, problem)
    store.saveRole(role)
    return reply.code(201).send(role)
  })
  app.patch<{ Params: { id: string } }>('/api/roles/:id', (request, reply) => {
    const before = find(request.params.id)
    if (!before) return refuse(reply, 404, 'This role no longer exists')
    const role = { id: before.id, ...newRole.parse(request.body) }
    if (role.name !== before.name) {
      const fixed = store.people().find((p) => !p.added && isSameRole(p.role, before.name))
      if (isFixed(before)) return refuse(reply, 400, `EverTower needs the role “${before.name}” under this name`)
      if (fixed) return refuse(reply, 400, `${fixed.name} has this role in ever-tower.config.json`)
      if (isTaken(role.name, role.id)) return refuse(reply, 409, `The role “${role.name}” exists already`)
      // The name leads to the instructions, so another name would be another role.
      const having = havingRole(before.name)
      if (having.length > 0) return refuse(reply, 409, `Still the role of ${having.join(', ')}, whose instructions go by this name`)
    }
    const problem = collector.rolesWithFiles().find((r) => r.id === role.id)?.file ? null : saveText(role.name, role.description, request.body)
    if (problem) return refuse(reply, 409, problem)
    store.saveRole(role)
    return reply.send(role)
  })
  trash.restores<Role>('role', (role) => {
    if (isTaken(role.name)) return `The role “${role.name}” exists already`
    store.saveRole(role)
    return null
  })
  app.delete<{ Params: { id: string } }>('/api/roles/:id', (request, reply) => {
    const role = find(request.params.id)
    if (!role) return refuse(reply, 404, 'This role no longer exists')
    if (isFixed(role)) return refuse(reply, 400, `EverTower needs the role “${role.name}”`)
    const having = havingRole(role.name)
    if (having.length > 0) return refuse(reply, 409, `Still the role of ${having.join(', ')}`)
    const using = store.workflows().filter((w) => w.steps.some((s) => isSameRole(s.role, role.name)))
    if (using.length > 0) return refuse(reply, 409, `Still used in ${using.map((w) => `“${w.name}” of ${w.repo}`).join(', ')}`)
    store.deleteRole(role)
    trash.put({ kind: 'role', name: role.name }, role)
    return reply.code(204).send()
  })
}

/** Only the page calls these, after the user has confirmed what it showed. */
function addReplacements(app: FastifyInstance, replacements: Replacements): void {
  const ids = z.array(z.string().min(1)).max(100)
  app.post('/api/replacements', (request, reply) => {
    const { leaving, successor, told } = z.object({ leaving: ids, successor: z.string().min(1), told: ids }).parse(request.body)
    const problem = replacements.begin([...new Set(leaving)], successor, [...new Set(told)])
    return problem ? refuse(reply, 409, problem) : reply.code(204).send()
  })
  app.delete<{ Params: { id: string } }>('/api/replacements/:id', (request, reply) =>
    (replacements.cancel(request.params.id) ? reply.code(204).send() : refuse(reply, 409, 'It is too late: the change has been made already.')))
}

function addPeople(app: FastifyInstance, { store, collector, outbox, employer, briefing, meetings }: Deps, photosDir: string): void {
  const isPerson = isPersonIn(store)
  const knownRole = z.string().refine((role) => store.roles().some((r) => r.name === role), 'Unknown role')
  const someone = z.object({
    sessionId: z.string().min(1),
    /** The version of the role's instructions that the page showed. */
    print: z.string().optional(),
    name,
    role: z.string().trim().min(1).max(40, 'The name of the role is too long'),
    photo: z.string().refine((photo) => PORTRAITS.some((p) => p.photo === photo) || ((UPLOADED.test(photo) || createdIsMan(photo) !== null) && existsSync(join(photosDir, basename(photo)))), 'Please choose one of the photos'),
  })
  const newPerson = someone.extend({ assignment: assignment.optional() }).refine(({ role, photo }) => isFitting(photo, role), NEEDS_MAN)
  const newSuccessor = someone.omit({ role: true }).extend({ /** Someone who is lost. */ succeeds: z.string(), /** Only needed when no photo tells. */ isMan: z.boolean().optional() })
  /** Someone who comes back may have their own name. */
  const isKnownName = (name: string, comingBack?: string) => [...store.people(), ...store.removedNames()].some((p) => p.id !== comingBack && p.name.toLowerCase() === name.toLowerCase())
  const savePhoto = (type: string | undefined, body: Buffer): string | null => {
    const image = IMAGES[type as keyof typeof IMAGES]
    if (!image?.matches(body)) return null
    const file = `${randomUUID()}.${image.extension}`
    writeFileSync(join(photosDir, file), body, { mode: 0o600 })
    return `/photos/${file}`
  }

  /** A new person for the work of someone who can't come back. */
  const addSuccessor = async (body: unknown, reply: FastifyReply) => {
    const { sessionId, print, name, photo, succeeds, isMan: said } = newSuccessor.parse(body)
    if (isKnownName(name)) return refuse(reply, 409, `There is or was already someone called ${name}`)
    const choice = collector.choicesFor(sessionId)?.successors.find((p) => p.id === succeeds)
    const found = collector.findSession(sessionId)
    const old = store.people().find((p) => p.id === succeeds)
    if (!choice || !found || !old) return refuse(reply, 409, 'Nobody can take over from this person in this session')
    if (choice.obstacle) return refuse(reply, 409, choice.obstacle.reason)
    if (choice.file && choice.file.print !== print) return refuse(reply, 409, 'The file of this role has changed. Look at what it allows, then try again.')
    if (store.photoOwner(photo) !== null) return refuse(reply, 409, PHOTO_TAKEN)
    const isMan = choice.isMan ?? said
    if (isMan === undefined) return refuse(reply, 400, `Please say whether ${old.name} is a man or a woman`)
    if ((isManIn(photo) ?? isMan) !== isMan) return refuse(reply, 400, `Please choose the photo of a ${isMan ? 'man' : 'woman'}, like ${old.name}`)
    if (!isFitting(photo, choice.role)) return refuse(reply, 400, NEEDS_MAN)
    const added = succeed(store, old, found, { name, photo, isMan }, { role: choice.role, at: collector.takeOverTime(old.id, sessionId), theirs: collector.sessionsOf(old.id), others: collector.sessionsWithAgent(found) })
    if (print) collector.approveRole(added.id, print)
    collector.peopleChanged()
    await collector.refreshStates()
    return reply.code(201).send(added)
  }

  if (employer) {
    addCandidates(app, {
      store, collector, outbox, employer, briefing, meetings, schemas: { person: someone.pick({ name: true, role: true, photo: true }), assignment },
      problemWith: ({ name, role, photo }) => (isKnownName(name) ? `There is or was already someone called ${name}`
        : store.photoOwner(photo) !== null ? PHOTO_TAKEN : isFitting(photo, role) ? null : NEEDS_MAN),
    })
  }
  app.get<{ Params: { id: string } }>('/api/sessions/:id', (request, reply) => {
    const choices = collector.choicesFor(request.params.id)
    return choices ? reply.header('cache-control', 'no-store').send(choices) : refuse(reply, 404, 'This session is closed')
  })
  /** Someone goes on in a session that is nobody's, also in the other tool. Within Claude Code that changes the role. */
  app.post<{ Params: { id: string } }>('/api/people/:id/sessions', async (request, reply) => {
    const { sessionId, print } = z.object({ sessionId: z.string().min(1), print: z.string().optional() }).parse(request.body)
    const choice = collector.choicesFor(sessionId)?.returning.find((p) => p.id === request.params.id)
    if (!choice) return refuse(reply, 409, 'This person can’t go on in this session')
    if (choice.obstacle) return refuse(reply, 409, choice.obstacle.reason)
    if (choice.file && choice.file.print !== print) return refuse(reply, 409, 'The file of this role has changed. Look at what it allows, then try again.')
    const found = collector.findSession(sessionId)
    const person = store.people().find((p) => p.id === choice.id)
    if (!found || !person) return refuse(reply, 409, 'This person can’t go on in this session')
    if (choice.role !== person.role && !isFitting(person.photo, choice.role)) return refuse(reply, 400, NEEDS_MAN)
    continueIn(store, person, found, { role: choice.role, before: choice.movesFrom ? collector.sessionsOf(person.id) : null, others: collector.sessionsWithAgent(found) })
    collector.peopleChanged()
    if (choice.file && print) collector.approveRole(person.id, print)
    await collector.refreshStates()
    return reply.code(204).send()
  })
  /** The user has read a changed role file and wants it to be used. */
  app.post<{ Params: { id: string } }>('/api/people/:id/role-version', async (request, reply) => {
    const { print } = z.object({ print: z.string().min(1) }).parse(request.body)
    if (!isPerson(request.params.id)) return refuse(reply, 404, 'Unknown person')
    const problem = collector.approveRole(request.params.id, print)
    if (problem) return reply.code(409).send({ message: problem.reason, obstacle: problem.ways.length > 0 ? problem : undefined })
    await collector.refreshStates()
    return reply.code(204).send()
  })
  app.post('/api/people', async (request, reply) => {
    if (typeof request.body === 'object' && request.body !== null && 'succeeds' in request.body) return addSuccessor(request.body, reply)
    const { sessionId, print, ...person } = newPerson.parse(request.body)
    const found = collector.findSession(sessionId)
    const before = found ? comesBack(store, found, person.photo) : undefined
    if (isKnownName(person.name, before?.id)) return refuse(reply, 409, `There is or was already someone called ${person.name}`)
    if (!found) return refuse(reply, 404, 'This agent is no longer running, or is already in EverTower')
    const owner = store.photoOwner(person.photo)
    if (owner !== null && owner !== before?.id && before?.photo !== person.photo) return refuse(reply, 409, PHOTO_TAKEN)
    const choice = collector.choicesFor(sessionId)?.roles.find((r) => r.name === person.role)
    if (!choice) return refuse(reply, 400, 'Unknown role')
    if (choice.obstacle) return refuse(reply, 409, choice.obstacle.reason)
    if (found.tool === 'pi' && choice.file?.print !== print) return refuse(reply, 409, 'The file of this role has changed. Look at what it allows, then add the agent again.')
    const taken = problemOfLead(store, repoForPath(store.config(), found.path)?.name ?? projectName(store.config(), found.path), person.role, [before?.id])
    if (taken) return refuse(reply, 409, taken)
    if (!store.roles().some((r) => r.name === choice.name)) store.saveRole({ id: randomUUID(), name: choice.name, description: choice.description.slice(0, 500) })
    const added = addPerson(store, found, person, collector.sessionsWithAgent(found))
    // If the file changes at this very moment, the profile asks once more.
    if (print) collector.approveRole(added.id, print)
    collector.peopleChanged()
    // The role is applied now, not with the next look.
    await collector.refreshStates()
    return reply.code(201).send(added)
  })
  app.delete<{ Params: { id: string } }>('/api/people/:id', (request, reply) => {
    if (!isPerson(request.params.id)) return refuse(reply, 404, 'Unknown person')
    // Someone else may get the same agent later, but not these sessions. In pi they are always written down.
    const theirs = collector.sessionsOf(request.params.id).filter((x) => x.tool === 'claude')
    if (!store.removeAdded(request.params.id)) return refuse(reply, 400, 'This person is in ever-tower.config.json and can only be removed there')
    theirs.forEach(store.giveSession)
    collector.peopleChanged()
    return reply.code(204).send()
  })

  app.patch<{ Params: { id: string } }>('/api/people/:id', async (request, reply) => {
    const { id } = request.params
    const person = store.people().find((p) => p.id === id && isPerson(id))
    if (!person) return refuse(reply, 404, 'Unknown person')
    const { role, assignment: assigned, ...patch } = z.object({ assignment: assignment.optional(), name: name.optional(), role: knownRole.optional(), character: z.string().trim().min(1, 'Please describe the character').max(200, 'The character is too long').optional() }).parse(request.body)
    if (role !== undefined) {
      if (!isFitting(person.photo, role)) return refuse(reply, 400, NEEDS_MAN)
      if (!person.added) return refuse(reply, 400, 'This person’s role is in ever-tower.config.json')
      const problem = collector.problemOfChange(id, role)
      if (problem) return reply.code(409).send({ message: problem.reason, obstacle: problem })
      const taken = problemOfLead(store, person.repo, role, [id])
      if (taken) return refuse(reply, 409, taken)
      changeRole(store, id, role)
      collector.peopleChanged()
      await collector.refreshStates()
    }
    if (assigned) store.setAssignment(id, assigned)
    return reply.send(store.updatePerson(id, patch))
  })

  app.addContentTypeParser(Object.keys(IMAGES), { parseAs: 'buffer', bodyLimit: MAX_PHOTO_BYTES }, (_request, body, done) => done(null, body))
  app.put<{ Params: { id: string }; Body: Buffer }>('/api/people/:id/photo', { bodyLimit: MAX_PHOTO_BYTES }, (request, reply) => {
    if (!isPerson(request.params.id)) return refuse(reply, 404, 'Unknown person')
    const photo = savePhoto(request.headers['content-type'], request.body)
    return photo ? reply.send(store.updatePerson(request.params.id, { photo })) : refuse(reply, 415, NO_PICTURE)
  })
  /** For someone who isn't there yet. */
  app.post<{ Body: Buffer }>('/api/photos', { bodyLimit: MAX_PHOTO_BYTES }, (request, reply) => {
    const photo = Buffer.isBuffer(request.body) ? savePhoto(request.headers['content-type'], request.body) : null
    return photo ? reply.code(201).send({ photo }) : refuse(reply, 415, NO_PICTURE)
  })
}

function addMessages(app: FastifyInstance, { store, outbox }: Deps): void {
  const newMessage = z.object({
    id: z.uuid(),
    to: z.array(z.object({ personId: z.string().refine(canGetMessages(store), 'Unknown person'), session: z.string().min(1), wake: z.string().min(1).optional() })).min(1, 'Choose who gets the message'),
    text: z.string().max(MAX_TEXT_LENGTH, 'The message is too long').refine((t) => t.trim() !== '', 'Please write a message'),
    urgent: z.boolean(),
    answers: z.string().nullable(),
    audience: z.enum(['all', 'affected']).nullable().optional(),
    chat: z.string().min(1).optional(),
    replaces: z.string().min(1).optional(),
    waits: z.array(z.string().min(1)).max(100).optional(),
  })
  app.post('/api/messages', (request, reply) => {
    // The result arrives as a live event: sending takes a few seconds.
    outbox.send(newMessage.parse(request.body)).catch((error) => console.error(error))
    return reply.code(202).send()
  })
  /** While the user writes a new version, the agents are asked to wait. */
  app.put<{ Params: { id: string } }>('/api/messages/:id/edit', (request, reply) => {
    outbox.hold(request.params.id).catch((error) => console.error(error))
    return reply.code(204).send()
  })
  app.delete<{ Params: { id: string } }>('/api/messages/:id/edit', (request, reply) => {
    outbox.release(request.params.id).catch((error) => console.error(error))
    return reply.code(204).send()
  })
  app.delete<{ Params: { id: string } }>('/api/messages/:id', (request, reply) => {
    outbox.withdraw(request.params.id).catch((error) => console.error(error))
    return reply.code(204).send()
  })
}

function addItems(app: FastifyInstance, { store, collector, suggester, post }: Deps): void {
  app.post<{ Params: { id: string } }>('/api/items/:id/pass', (request, reply) => {
    const { to } = z.object({ to: z.string().min(1) }).parse(request.body)
    const item = collector.items().find((i) => i.id === request.params.id)
    if (!item || !post) return refuse(reply, 404, 'This message no longer exists')
    const problem = post.passReply(item, to)
    return problem ? refuse(reply, 409, problem) : reply.code(204).send()
  })
  // Only here: its agent isn't told.
  app.delete<{ Params: { id: string } }>('/api/items/:id', (request, reply) => {
    const { id } = request.params
    if (!collector.items().some((i) => i.id === id && !i.outgoing)) return refuse(reply, 404, 'This message no longer exists')
    if (store.hideItem(id)) collector.outgoingChanged()
    return reply.code(204).send()
  })
  const set = (aside: boolean) => (request: { params: { id: string } }, reply: FastifyReply) => {
    const { id } = request.params
    if (!collector.items().some((i) => i.id === id)) return refuse(reply, 404, 'This message no longer exists')
    if (store.setAside(id, aside)) collector.outgoingChanged()
    return reply.code(204).send()
  }
  app.post<{ Params: { id: string } }>('/api/items/:id/suggestion', async (request, reply) => {
    const item = collector.items().find((i) => i.id === request.params.id)
    if (!item) return refuse(reply, 404, 'This message no longer exists')
    const { from } = item
    const author = from.type === 'person' ? store.config().people.find((p) => p.id === from.personId && isCurrent(p)) : undefined
    const isWanted = author && canSuggest(item, collector.states().find((s) => s.personId === author.id), author)
    return reply.send({ text: suggester && isWanted ? await suggester(item, toolOf(item, author) ?? 'claude') : null })
  })
  app.put<{ Params: { id: string } }>('/api/items/:id/aside', set(true))
  app.delete<{ Params: { id: string } }>('/api/items/:id/aside', set(false))
}

/** The user's own picture: you.png, you.jpg or you.webp. Saved in the page, or put there by the user. */
function findYourPhoto(photosDir: string): string | null {
  for (const { extension } of Object.values(IMAGES)) {
    const file = statSync(join(photosDir, `you.${extension}`), { throwIfNoEntry: false })
    // The time makes the browser load a new picture.
    if (file) return `/photos/you.${extension}?v=${Math.floor(file.mtimeMs)}`
  }
  return null
}

function addYourPhoto(app: FastifyInstance, photosDir: string): void {
  const removeAll = (except?: string) => {
    for (const { extension } of Object.values(IMAGES)) if (extension !== except) rmSync(join(photosDir, `you.${extension}`), { force: true })
  }
  app.put<{ Body: Buffer }>('/api/you/photo', { bodyLimit: MAX_PHOTO_BYTES }, (request, reply) => {
    const image = IMAGES[request.headers['content-type'] as keyof typeof IMAGES]
    if (!image || !Buffer.isBuffer(request.body) || !image.matches(request.body)) return refuse(reply, 415, NO_PICTURE)
    // Complete before it takes the old one's place.
    const fresh = join(photosDir, `new-${randomUUID()}`)
    writeFileSync(fresh, request.body, { mode: 0o600 })
    renameSync(fresh, join(photosDir, `you.${image.extension}`))
    removeAll(image.extension)
    return reply.code(204).send()
  })
  app.delete('/api/you/photo', (_request, reply) => {
    removeAll()
    return reply.code(204).send()
  })
}

/** Everything about the user's phone. */
function addSignal(app: FastifyInstance, signal: SignalService): void {
  const newText = z.object({ id: z.uuid(), chat: z.string().min(1), text: z.string().max(MAX_TEXT_LENGTH, 'The message is too long').refine((t) => t.trim() !== '', 'Please write a message') })
  app.post('/api/signal', async (request, reply) => {
    const { account } = z.object({ account: z.string().min(1).optional() }).parse(request.body ?? {})
    await signal.connect(account)
    return reply.code(204).send()
  })
  app.post('/api/signal/check', async (_request, reply) => {
    await signal.check()
    return reply.code(204).send()
  })
  app.delete('/api/signal', async (_request, reply) => {
    await signal.disconnect()
    return reply.code(204).send()
  })
  app.post('/api/signal/messages', (request, reply) => {
    signal.write(newText.parse(request.body))
    return reply.code(202).send()
  })
  app.post('/api/signal/used', (_request, reply) => {
    signal.used()
    return reply.code(204).send()
  })
  app.put('/api/signal/timing', (request, reply) => {
    signal.setTiming(timingInput.parse(request.body))
    return reply.code(204).send()
  })
  app.post('/api/signal/again', (_request, reply) => {
    signal.again()
    return reply.code(202).send()
  })
}

const newFolder = z.object({ tool: z.enum([...TOOLS, 'roles', 'workflows']), dir: z.string().trim().min(1, 'Please enter a folder').max(1000, 'The path is too long') })

/** The user chooses where a tool keeps its files. */
function addPlaces(app: FastifyInstance, { file, restart }: NonNullable<Deps['settings']>, claudeDir: string): void {
  app.get('/api/folders', (request, reply) => {
    const { tool, dir } = newFolder.extend({ tool: z.enum([...TOOLS, 'roles', 'workflows', 'project']) }).parse(request.query)
    try {
      return reply.header('cache-control', 'no-store').send(listFolders(tool, toFolder(dir)))
    } catch {
      return refuse(reply, 400, `EverTower isn’t allowed to open ${dir}`)
    }
  })
  app.put('/api/places', (request, reply) => {
    const { tool, dir } = newFolder.parse(request.body)
    const folder = toFolder(dir)
    const problem = folderProblem(tool, folder)
    if (problem) return refuse(reply, 400, problem)
    if (tool === 'roles' && overlapsClaude(folder, claudeDir)) return refuse(reply, 400, 'Claude Code finds the roles in there by itself. Please choose another folder for your own.')
    saveFolder(file, tool, folder)
    // The answer has to be out before the server ends.
    if (restart) reply.raw.once('finish', restart)
    return reply.send({ restarts: restart !== null })
  })
}

export function buildServer(deps: Deps): FastifyInstance {
  const { config, store, collector, employer, signal, places, settings, workflows, queue, imports, adviser, post } = deps
  const photosDir = join(config.dataDir, 'photos')
  mkdirSync(photosDir, { recursive: true, mode: 0o700 })

  const app = Fastify({ forceCloseConnections: true })
  app.setErrorHandler((error: Error & { statusCode?: number }, _request, reply) => {
    if (error instanceof z.ZodError) return refuse(reply, 400, error.issues.map((i) => i.message).join('. '))
    const status = error.statusCode ?? 500
    if (status >= 500) console.error(error)
    return refuse(reply, status, status >= 500 ? 'Something went wrong in ever-tower. See its terminal for details.' : error.message)
  })
  addProtection(app, config)
  addLiveEvents(app, [collector, ...(queue ? [queue] : []), ...(signal ? [signal] : []), ...(places ? [places] : []), ...(post ? [post] : []), ...(imports ? [imports] : []), ...(deps.replacements ? [deps.replacements] : [])])
  if (settings) addPlaces(app, settings, config.claudeDir)
  if (signal) addSignal(app, signal)
  const trash = createTrash(store)
  addTrash(app, trash)
  addConversations(app, deps, trash)
  addPeople(app, deps, photosDir)
  if (deps.closer) addSessions(app, { store, collector, closer: deps.closer })
  if (deps.closer && deps.wake) addStart(app, { store, collector, closer: deps.closer, wake: deps.wake })
  addYourPhoto(app, photosDir)
  if (deps.replacements) addReplacements(app, deps.replacements)
  const ownRoles = createOwnRoles({ store, config, roles: collector.rolesWithFiles })
  addRoles(app, deps, ownRoles, trash)
  if (imports && adviser) addImports(app, { store, ownRoles, roles: collector.rolesWithFiles, imports, adviser })
  addMessages(app, deps)
  addItems(app, deps)
  if (queue) addQueue(app, { store, queue, changed: queue.changed, trash })
  addGroups(app, { store, states: collector.states, trash })
  if (workflows) addWorkflows(app, { store, helperFor: collector.helperFor, allowHelpers: ownRoles.allowHelpers, trash })

  app.get('/api/state', (_request, reply) => {
    const state: TowerState = {
      people: store.people(), seed: store.seed(), usedPhotos: store.usedPhotos(), states: collector.states(), running: collector.running(), roles: collector.rolesWithFiles(), ...(config.rolesDir && { rolesDir: config.rolesDir }), projects: employer ? projectsToMeetIn(store) : [], conversations: store.conversations(), items: [...collector.items(), ...(signal?.items() ?? [])], ...(signal && { signal: signal.state() }), ...(places && { places: places.list() }), ...(post && { mail: post.state() }), warnings: collector.warnings(), ...(workflows && { workflows: workflows.list() }), ...(queue && { queue: queue.state(), groups: groupStates(store) }), ...(imports && { imports: imports.state() }),
      yourPhoto: findYourPhoto(photosDir), ...(deps.replacements && { replacements: deps.replacements.state() }),
    }
    return reply.header('cache-control', 'no-store').send(state)
  })
  if (post) app.put('/api/mail', (request, reply) => {
    post.pause(z.object({ paused: z.boolean() }).parse(request.body).paused)
    return reply.code(204).send()
  })
  serveFiles(app, '/photos/', photosDir)
  if (existsSync(PAGE_DIR)) serveFiles(app, '/', PAGE_DIR, 'index.html')
  else app.get('/', (_request, reply) => reply.send('The page is not built yet. Run "npm run build" and start ever-tower again.'))
  return app
}
