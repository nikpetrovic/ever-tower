import { isStillMarked, letterText, LONGEST_LETTER } from '../shared/letter.ts'
import { meetingText } from '../shared/meeting.ts'
import { shorten } from '../shared/short.ts'
import { isPassed, passedId } from './missed.ts'
import type { MailState } from '../shared/letter.ts'
import { withoutSecrets } from '../shared/mask.ts'
import { TOOL_NAMES } from '../shared/tools.ts'
import type { Tool } from '../shared/tools.ts'
import type { Item, Person, PersonState, TowerEvent } from '../shared/types.ts'
import { reachableSession } from './catchUp.ts'
import type { SendOutcome } from './courier.ts'
import type { AddOnSession, Verdict } from './piLink.ts'
import type { LetterRow, Store } from './store.ts'
import { isDeepStrictEqual } from 'node:util'

interface Link { answer: (sessionId: string, id: string, verdict: Verdict) => Promise<boolean> }
interface Deps {
  store: Store
  personOf: (sessionId: string) => string | null
  states: () => PersonState[]
  links: Partial<Record<Tool, Link>>
  pass: (to: { personId: string; session: string }, letter: { id: string; text: string }) => Promise<SendOutcome>
  onChange: () => void
  now?: () => number
}
export type Post = ReturnType<typeof createPost>

const HOUR_MS = 60 * 60 * 1000
export const MOST_AN_HOUR = 20
const RETRY_AFTER_MS = 60_000
const MOST_TRIES = 5
const SETUP = 'Run “npm run setup” in EverTower’s folder once'
const HOW: Record<Tool, string> = {
  claude: `${SETUP}, then click Restart in the agent’s profile.`,
  pi: `${SETUP}, then type /reload in this session.`,
  copilot: `${SETUP}, then close this session and continue it.`,
}

const refuse = (text: string): Verdict => ({ ok: false, text })
const isColleague = (p: Person) => !p.former && !p.candidate
const firstName = (name: string) => name.trim().split(/\s+/)[0]!.toLowerCase()

/** Whom an agent means: a whole name, or a first name that only one of them has. */
function receiverNamed(name: string, people: Person[]): Person | string {
  const wanted = name.trim().replace(/^@/, '').toLowerCase()
  const exact = people.filter((p) => p.name.toLowerCase() === wanted || p.id === name)
  const found = exact.length > 0 ? exact : people.filter((p) => firstName(p.name) === wanted)
  if (found.length === 1) return found[0]!
  const names = (found.length > 1 ? found : people).map((p) => p.name).join(', ')
  return found.length > 1 ? `Several colleagues have this name: ${names}. Use the whole name.` : `Nobody here is called “${name.slice(0, 80)}”. Your colleagues: ${names || 'nobody yet'}. For the user, write your normal reply.`
}

/** Passes messages between agents in any tool. The connection says whose it is, never the message. */
export function createPost({ store, personOf, states, links, pass, onChange, now = Date.now }: Deps) {
  store.forgetPosting()
  const listeners = new Set<(e: TowerEvent) => void>()
  const deciding = new Set<string>()
  const underWay = new Set<string>()
  const failedAt = new Map<string, number>()
  /** Open sessions that can hand over messages now. */
  const connected = new Map<Tool, ReadonlySet<string>>()
  let shown: MailState | null = null

  const mayTalk = ({ id }: Person): boolean => states().find((s) => s.personId === id)?.mail !== 'none'
  const sinceAnHour = () => new Date(now() - HOUR_MS).toISOString()
  const isAtLimit = (a: string, b: string) => store.lettersBetween(a, b, sinceAnHour()) >= MOST_AN_HOUR
  /** Of the open sessions. Nobody is told anything about someone who isn't running. */
  const problemOf = (person: Person, all: PersonState[]): string | null => {
    const { consoles = [], mail } = all.find((s) => s.personId === person.id) ?? {}
    if (consoles.length === 0) return null
    // In pi, EverTower knows what is meant.
    if (mail === 'none' || (mail === 'old' && consoles.some((c) => c.tool !== 'pi'))) return `The file of the role “${person.role}” doesn’t allow ${mail === 'none' ? 'messages' : 'messages to every tool'}. Add these to its tools: SendMessage, ListAgents, send_message, mcp__ever-tower__send_message. ${consoles.some((c) => c.tool) ? 'Then close the session and continue it.' : 'Then click Restart in the agent’s profile.'}`
    const missing = consoles.find((c) => c.sessionId && connected.has(c.tool ?? 'claude') && !connected.get(c.tool ?? 'claude')!.has(c.sessionId))
    if (!missing) return null
    const tool = missing.tool ?? 'claude'
    return `The session “${missing.name}” in ${TOOL_NAMES[tool]} can’t hand over messages yet. ${HOW[tool]}`
  }
  const state = (): MailState => {
    const people = store.people().filter(isColleague)
    const all = states()
    const alarm = store.mailAlarm()
    const nameOf = (id: string) => people.find((p) => p.id === id)?.name
    return {
      paused: store.isMailPaused(),
      ...(alarm && { alarm }),
      limited: store.busyPairs(sinceAnHour(), MOST_AN_HOUR).flatMap(({ a, b }) => (nameOf(a) && nameOf(b) ? [`${nameOf(a)} and ${nameOf(b)}`] : [])),
      cant: Object.fromEntries(people.flatMap((p) => { const problem = problemOf(p, all); return problem ? [[p.id, problem]] : [] })),
    }
  }
  const show = () => {
    const next = state()
    if (isDeepStrictEqual(next, shown)) return
    shown = next
    listeners.forEach((fn) => fn({ type: 'mail', mail: next }))
  }

  /** Where someone gets it. In pi only with the add-on that limits them to reading, because pi asks nobody. */
  const sessionFor = (personId: string): string | null => {
    const isCandidate = store.people().some((p) => p.id === personId && p.candidate)
    const state = states().find((s) => s.personId === personId)
    const name = reachableSession(state)
    const console = state?.consoles?.find((c) => c.name === name)
    // A candidate is limited to reading anyway.
    return console?.tool === 'pi' && !isCandidate && !(console.sessionId && connected.get('pi')?.has(console.sessionId)) ? null : name
  }
  /** Without the note about the sender, a colleague's message could be taken for the user's. */
  const isSafe = (outcome: SendOutcome, session: string, text: string): boolean => !outcome.ok || outcome.exact
    || (outcome.sent?.length === 1 && outcome.sent[0]!.to === session && typeof outcome.sent[0]!.message === 'string' && isStillMarked(outcome.sent[0]!.message, text))

  /** Both are still in the conversation, and it is still one with a candidate. */
  const isStillMeeting = (chatId: string, both: Person[]): boolean => {
    const members = store.conversations().find((c) => c.id === chatId)?.members ?? []
    return both.some((p) => p.candidate) && both.every((p) => !p.former && members.includes(p.id))
  }
  const deliver = async (letter: LetterRow): Promise<boolean> => {
    const people = store.people()
    const [from, to] = [people.find((p) => p.id === letter.from), people.find((p) => p.id === letter.to)]
    const session = sessionFor(letter.to)
    if (!from || !to || (letter.chat ? !isStillMeeting(letter.chat, [from, to]) : !isColleague(to) || (!mayTalk(to) && !isPassed(letter.id)))) {
      store.setLetter(letter.id, 'failed')
      return true
    }
    if (session === null) return false
    const text = letter.chat ? meetingText(from, to, letter.text) : letterText(from, letter.text, mayTalk(from))
    store.beginLetter(letter.id, text)
    const outcome = await pass({ personId: to.id, session }, { id: letter.id, text }).catch((error: Error): SendOutcome => ({ ok: false, reason: error.message, unknown: false }))
    if (!isSafe(outcome, session, text)) {
      store.setMailPaused(true)
      store.setMailAlarm(`A message from ${from.name} to ${to.name} was changed on its way, and may look as if you had written it, or have reached someone else. Check in the terminal of ${to.name} what arrived. Until you switch them on again, EverTower passes on no messages between agents.`)
    }
    if (outcome.ok || outcome.unknown) {
      store.setLetter(letter.id, outcome.ok ? 'sent' : 'unknown')
      return true
    }
    store.setLetter(letter.id, letter.tries + 1 >= MOST_TRIES ? 'failed' : 'waiting')
    return false
  }
  /** One after another, so that they arrive in order. */
  const bring = async (letters: LetterRow[]) => {
    for (const letter of letters) {
      if (store.isMailPaused()) return
      const isDone = await deliver(letter)
      onChange()
      if (!isDone) {
        failedAt.set(letter.to, now())
        return
      }
    }
  }
  const look = () => {
    if (!store.isMailPaused()) {
      for (const [to, letters] of Map.groupBy(store.waitingLetters(), (l) => l.to)) {
        if (underWay.has(to) || now() - (failedAt.get(to) ?? -Infinity) < RETRY_AFTER_MS) continue
        if (sessionFor(to) === null) continue
        underWay.add(to)
        bring(letters).catch((error) => { failedAt.set(to, now()); console.error(error) }).finally(() => { underWay.delete(to); if (store.waitingLetters().some((l) => l.to === to)) look() })
      }
    }
    show()
  }

  const accept = (sessionId: string, { id, to, text }: { id: string; to: string; text: string }): Verdict => {
    const people = store.people()
    const from = people.find((p) => p.id === personOf(sessionId))
    if (!from || !isColleague(from)) return refuse('Not sent: only agents who are employed in EverTower can write to others.')
    const before = store.letter(id)
    if (before) return before.session === sessionId ? { ok: true, text: 'EverTower has it already.' } : refuse('Not sent.')
    if (store.isMailPaused()) return refuse('Not sent: the user has paused messages between agents. Tell the user in your reply what you wanted to say.')
    if (states().find((s) => s.personId === from.id)?.roleProblem) return refuse('Not sent: your role isn’t active at the moment. Tell the user.')
    if (!mayTalk(from)) return refuse('Not sent: your role doesn’t allow messages to others.')
    const receiver = receiverNamed(to, people.filter((p) => isColleague(p) && p.id !== from.id))
    if (typeof receiver === 'string') return refuse(`Not sent. ${receiver}`)
    if (!mayTalk(receiver)) return refuse(`Not sent: the role of ${receiver.name} doesn’t allow messages. Tell the user what ${receiver.name} should know.`)
    if (isAtLimit(from.id, receiver.id)) return refuse(`Not sent: you and ${receiver.name} have written ${MOST_AN_HOUR} messages to each other within an hour. Stop, and tell the user where you stand.`)
    store.addLetter({ id, session: sessionId, from: from.id, to: receiver.id, at: new Date(now()).toISOString(), text: withoutSecrets(text) })
    onChange()
    const isThere = sessionFor(receiver.id) !== null
    return { ok: true, text: isThere
      ? `EverTower passes it on to ${receiver.name} now. An answer comes as a new message, so don’t wait for it.`
      : `${receiver.name} can’t be reached now, and gets it when they are back. Tell the user if it is urgent.` }
  }

  return {
    /** What the open sessions of a tool want to send. Called at every look at them. */
    take(tool: Tool, sessions: Pick<AddOnSession, 'sessionId' | 'letters' | 'available'>[]): void {
      connected.set(tool, new Set(sessions.filter((s) => s.letters && (!s.available || s.available.includes('send_message'))).map((s) => s.sessionId)))
      for (const { sessionId, letters = [] } of sessions) {
        for (const letter of letters.filter((l) => !deciding.has(l.id))) {
          deciding.add(letter.id)
          let verdict: Verdict
          try {
            verdict = accept(sessionId, letter)
          } catch (error) {
            console.error(error)
            verdict = refuse('Not sent: EverTower had a problem. Tell the user.')
          }
          // Asked again when the answer didn't arrive. What is saved isn't sent twice.
          void (links[tool]?.answer(sessionId, letter.id, verdict) ?? Promise.resolve(false)).catch(() => false).finally(() => deciding.delete(letter.id))
        }
      }
      look()
    },
    /** Passes a reply on to a colleague it addresses, because the user wants it. Gives the reason when that isn't possible. */
    passReply({ id, from, text, sessionId = '', missed = [], passed = [] }: Item, to: string): string | null {
      if (passed.some((p) => p.personId === to)) return null
      if (from.type !== 'person' || !missed.includes(to)) return 'This message isn’t addressed to them.'
      if (store.isMailPaused()) return 'Messages between agents are paused. Switch them on in Settings first.'
      const letter = passedId(id, to)
      if (store.letter(letter)) store.retryLetter(letter)
      else store.addLetter({ id: letter, session: sessionId, from: from.personId, to, at: new Date(now()).toISOString(), text: shorten(withoutSecrets(text), LONGEST_LETTER) })
      failedAt.delete(to)
      onChange()
      look()
      return null
    },
    look,
    state,
    /** Why someone can't write to the others now. */
    problemOf: (personId: string): string | null => {
      const person = store.people().find((p) => p.id === personId)
      return person ? problemOf(person, states()) : null
    },
    pause(paused: boolean): void {
      store.setMailPaused(paused)
      look()
    },
    subscribe(fn: (e: TowerEvent) => void): () => void {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
  }
}
