import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import fastifyStatic from '@fastify/static'
import Fastify from 'fastify'
import type { FastifyInstance, FastifyReply } from 'fastify'
import { z } from 'zod'
import type { Conversation, TowerState } from '../shared/types.ts'
import type { Collector } from './collector.ts'
import type { Config } from './config.ts'
import type { Outbox } from './outbox.ts'
import { fitsRole, PORTRAITS } from '../shared/portraits.ts'
import { addPerson } from './roster.ts'
import type { Store } from './store.ts'

const PAGE_DIR = resolve(import.meta.dirname, '../../dist')
const MAX_TEXT_LENGTH = 10_000
const MAX_PHOTO_BYTES = 2 * 1024 * 1024
const KEEP_ALIVE_MS = 25_000
const CONTENT_POLICY = "default-src 'self'; img-src 'self' blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"

const IMAGES = {
  'image/png': { extension: 'png', matches: (b: Buffer) => b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])) },
  'image/jpeg': { extension: 'jpg', matches: (b: Buffer) => b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) },
  'image/webp': { extension: 'webp', matches: (b: Buffer) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' },
}

interface Deps { config: Config; store: Store; collector: Collector; outbox: Outbox }

const name = z.string().trim().min(1, 'Please enter a name').max(80, 'The name is too long')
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

function addLiveEvents(app: FastifyInstance, collector: Collector): void {
  app.get('/api/events', (_request, reply) => {
    reply.hijack()
    const { raw } = reply
    raw.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
    raw.write(': connected\n')
    const stop = collector.subscribe((event) => raw.write(`data: ${JSON.stringify(event)}\n\n`))
    const keepAlive = setInterval(() => raw.write(': still here\n\n'), KEEP_ALIVE_MS)
    raw.on('close', () => {
      stop()
      clearInterval(keepAlive)
    })
  })
}

function addConversations(app: FastifyInstance, { store }: Deps): void {
  const isPerson = (id: string) => store.config().people.some((p) => p.id === id)
  const newConversation = z.object({
    name,
    members: z.array(z.string().refine(isPerson, 'Unknown person')).refine((m) => new Set(m).size >= 2, 'Choose at least two people'),
    updates: z.enum(['none', 'with']),
  })
  const find = (id: string) => store.conversations().find((c) => c.id === id)

  app.post('/api/conversations', (request, reply) => {
    const { members, ...rest } = newConversation.parse(request.body)
    const conversation: Conversation = { id: randomUUID(), ...rest, members: [...new Set(members)] }
    store.saveConversation(conversation)
    return reply.code(201).send(conversation)
  })
  app.patch<{ Params: { id: string } }>('/api/conversations/:id', (request, reply) => {
    const conversation = find(request.params.id)
    if (!conversation) return refuse(reply, 404, 'This conversation no longer exists')
    if (conversation.members === 'all') return refuse(reply, 400, 'This conversation can’t be changed')
    const renamed = { ...conversation, name: z.object({ name }).parse(request.body).name }
    store.saveConversation(renamed)
    return reply.send(renamed)
  })
  app.delete<{ Params: { id: string } }>('/api/conversations/:id', (request, reply) => {
    if (find(request.params.id)?.members === 'all') return refuse(reply, 400, 'This conversation can’t be deleted')
    store.deleteConversation(request.params.id)
    return reply.code(204).send()
  })
}

function addPeople(app: FastifyInstance, { store, collector }: Deps, photosDir: string): void {
  const isPerson = (id: string) => store.config().people.some((p) => p.id === id)
  const newPerson = z.object({
    sessionId: z.string().min(1),
    name,
    role: z.string().trim().min(1, 'Please enter a role').max(40, 'The role is too long'),
    photo: z.string().refine((photo) => PORTRAITS.some((p) => p.photo === photo), 'Please choose one of the photos'),
  }).refine(({ role, photo }) => PORTRAITS.every((p) => p.photo !== photo || fitsRole(p, role)), 'A worker needs a man’s photo')

  app.post('/api/people', (request, reply) => {
    const { sessionId, ...person } = newPerson.parse(request.body)
    if (store.people().some((p) => p.name.toLowerCase() === person.name.toLowerCase())) return refuse(reply, 409, `There is already someone called ${person.name}`)
    const found = collector.findSession(sessionId)
    if (!found) return refuse(reply, 404, 'This agent is no longer running, or is already in EverTower')
    const added = addPerson(store, found, person)
    collector.peopleChanged()
    return reply.code(201).send(added)
  })
  app.delete<{ Params: { id: string } }>('/api/people/:id', (request, reply) => {
    if (!isPerson(request.params.id)) return refuse(reply, 404, 'Unknown person')
    if (!store.removeAdded(request.params.id)) return refuse(reply, 400, 'This person is in ever-tower.config.json and can only be removed there')
    collector.peopleChanged()
    return reply.code(204).send()
  })

  app.patch<{ Params: { id: string } }>('/api/people/:id', (request, reply) => {
    if (!isPerson(request.params.id)) return refuse(reply, 404, 'Unknown person')
    return reply.send(store.updatePerson(request.params.id, z.object({ name }).parse(request.body)))
  })

  app.addContentTypeParser(Object.keys(IMAGES), { parseAs: 'buffer', bodyLimit: MAX_PHOTO_BYTES }, (_request, body, done) => done(null, body))
  app.put<{ Params: { id: string }; Body: Buffer }>('/api/people/:id/photo', { bodyLimit: MAX_PHOTO_BYTES }, (request, reply) => {
    if (!isPerson(request.params.id)) return refuse(reply, 404, 'Unknown person')
    const image = IMAGES[request.headers['content-type'] as keyof typeof IMAGES]
    if (!image?.matches(request.body)) return refuse(reply, 415, 'Please choose a JPEG, PNG or WebP picture')
    const file = `${randomUUID()}.${image.extension}`
    writeFileSync(join(photosDir, file), request.body, { mode: 0o600 })
    return reply.send(store.updatePerson(request.params.id, { photo: `/photos/${file}` }))
  })
}

function addMessages(app: FastifyInstance, { store, outbox }: Deps): void {
  const newMessage = z.object({
    id: z.uuid(),
    to: z.array(z.object({ personId: z.string().refine((id) => store.config().people.some((p) => p.id === id), 'Unknown person'), session: z.string().min(1) })).min(1, 'Choose who gets the message'),
    text: z.string().max(MAX_TEXT_LENGTH, 'The message is too long').refine((t) => t.trim() !== '', 'Please write a message'),
    urgent: z.boolean(),
    answers: z.string().nullable(),
    audience: z.enum(['all', 'affected']).nullable().optional(),
  })
  app.post('/api/messages', (request, reply) => {
    // The result arrives as a live event: sending takes a few seconds.
    outbox.send(newMessage.parse(request.body)).catch((error) => console.error(error))
    return reply.code(202).send()
  })
}

function addAsides(app: FastifyInstance, { store, collector }: Deps): void {
  const set = (aside: boolean) => (request: { params: { id: string } }, reply: FastifyReply) => {
    const { id } = request.params
    if (!collector.items().some((i) => i.id === id)) return refuse(reply, 404, 'This message no longer exists')
    if (store.setAside(id, aside)) collector.outgoingChanged()
    return reply.code(204).send()
  }
  app.put<{ Params: { id: string } }>('/api/items/:id/aside', set(true))
  app.delete<{ Params: { id: string } }>('/api/items/:id/aside', set(false))
}

/** The user's own picture is a file the user puts there: you.png, you.jpg or you.webp. */
function findYourPhoto(photosDir: string): string | null {
  for (const { extension } of Object.values(IMAGES)) {
    const file = statSync(join(photosDir, `you.${extension}`), { throwIfNoEntry: false })
    // The time makes the browser load a new picture.
    if (file) return `/photos/you.${extension}?v=${Math.floor(file.mtimeMs)}`
  }
  return null
}

export function buildServer(deps: Deps): FastifyInstance {
  const { config, store, collector } = deps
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
  addLiveEvents(app, collector)
  addConversations(app, deps)
  addPeople(app, deps, photosDir)
  addMessages(app, deps)
  addAsides(app, deps)

  app.get('/api/state', (_request, reply) => {
    const state: TowerState = {
      people: store.people(), states: collector.states(), running: collector.running(), conversations: store.conversations(), items: collector.items(), warnings: collector.warnings(),
      yourPhoto: findYourPhoto(photosDir),
    }
    return reply.header('cache-control', 'no-store').send(state)
  })
  app.register(fastifyStatic, { root: photosDir, prefix: '/photos/', index: false })
  if (existsSync(PAGE_DIR)) app.register(fastifyStatic, { root: PAGE_DIR, decorateReply: false })
  else app.get('/', (_request, reply) => reply.send('The page is not built yet. Run "npm run build" and start ever-tower again.'))
  return app
}
