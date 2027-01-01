import { randomInt, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { isChat } from '../shared/chat.ts'
import { withoutSecrets } from '../shared/mask.ts'
import { quoteOf } from '../shared/tags.ts'
import { addressedAt, greetedAt, hasSignal, inParts, isFromPhone, isOnlySignal, phoneCommand, phoneMessageId, SIGNAL, SIGNAL_NAME, signalItemId, summaryIn } from '../shared/signal.ts'
import type { PhoneCommand } from '../shared/signal.ts'
import type { Conversation, Item, Person, PersonState, SignalState, TowerEvent } from '../shared/types.ts'
import { HOLD } from './outbox.ts'
import type { NewMessage, Receiver } from './outbox.ts'
import type { Received, SignalCli } from './signalCli.ts'
import { SignalError } from './signalCli.ts'
import { elsewhereText, isForUser, quoteOfShown } from './signalElsewhere.ts'
import { createTiming, timingShape } from './signalTiming.ts'
import { OWN_COPY } from './store.ts'
import type { SignalRow, Store } from './store.ts'

const CODE_VALID_MS = 10 * 60_000
const CODE_TRIES = 5
const MOST_ACCEPTED = 5
/** A message from the phone that is older was written for another moment: the computer was asleep, or off. */
const TOO_LATE_MS = 60 * 60_000
/** An answer to what the user typed in the session itself. */
const QUICK_ANSWER_MS = 60_000
const LONGEST_TEXT = 10_000
const FIRST_RETRY_MS = 5000
const LONGEST_RETRY_MS = 5 * 60_000
/** Rows with only a part of a message. */
const ANSWERED = 'answered:'
const LONG_TEXT = 'text/x-signal-plain'
const CHOOSE = 'Write “Hey” and a name here, or choose Signal in a new conversation in EverTower.'
const list = new Intl.ListFormat('en')
const NOTES = [HOLD, 'removal-', 'resume-']

const settingsShape = z.object({ timing: timingShape.optional(), /** Since when this phone is connected. */ paired: z.string().optional(), account: z.string().nullable(), /** The account ID of the user's phone. */ phone: z.string().nullable(), /** Since when Signal has been in a conversation. Only what is newer goes to the phone. */ joined: z.record(z.string(), z.string()), /** When the phone asked for that, by its own clock. What it wrote earlier was for another conversation. */ asked: z.record(z.string(), z.string()).default({}), /** The phone has a new safety number. It stays so after a restart, until a code is sent. */ changed: z.boolean().default(false), /** The conversation Signal was put in last, and the one before. */ last: z.string().nullable().default(null), before: z.string().nullable().default(null) })
type Settings = z.infer<typeof settingsShape>
const NOTHING_SET: Settings = { account: null, phone: null, joined: {}, asked: {}, changed: false, last: null, before: null }

/** The user has to change something first. The server answers with this status. */
class SignalRefused extends Error { readonly statusCode = 409 }

interface Deps {
  cli: SignalCli
  store: Store
  items: () => Item[]
  states: () => PersonState[]
  /** Sends a message to agents, like one that was written on the page. */
  send: (message: NewMessage) => Promise<void>
  now?: () => number
  newCode?: () => string
}
export type SignalService = ReturnType<typeof createSignal>

/** Signal's messages show no Markdown, so bold text would only have stars around it. */
const plainText = (text: string): string => text.split(/(```[\s\S]*?```|`[^`\n]*`)/).map((part, i) => (i % 2 ? part : part.replace(/\*\*(\S(?:[^*\n]*\S)?)\*\*/g, '$1'))).join('')

/** The user's phone as a member of a conversation. Only the phone that has sent the code is listened to. */
export function createSignal({ cli, store, items, states, send, now = Date.now, newCode = () => String(randomInt(1_000_000)).padStart(6, '0') }: Deps) {
  const stored = store.signalSettings()
  let settings: Settings = stored === null ? NOTHING_SET : settingsShape.parse(JSON.parse(stored))
  let pairing: { code: string; until: number; tries: number; timer: NodeJS.Timeout; /** Whose new safety number was accepted. */ accepted: Set<string> } | null = null
  let retry: NodeJS.Timeout | undefined
  let retryAfter = FIRST_RETRY_MS
  let isEnded = false
  /** Counts the starts of Signal CLI, so that an answer to an earlier one is recognised. */
  let run = 0
  const listeners = new Set<(event: TowerEvent) => void>()
  const emit = (event: TowerEvent) => listeners.forEach((fn) => fn(event))
  const iso = (time = now()) => new Date(time).toISOString()

  /** Counts the connections with a phone. What came through an earlier one no longer counts as the user's word. */
  let connection = 0
  const change = (next: Partial<Settings>) => {
    if (next.phone !== undefined || next.changed) connection++
    settings = { ...settings, ...next }
    store.setSignalSettings(JSON.stringify(settings))
  }
  const show = (next: Omit<SignalState, 'undelivered'>) => {
    state = { ...next, ...(settings.account && { account: settings.account }), undelivered: undelivered(), timing: timing.state() }
    emit({ type: 'signal', signal: state })
  }
  const timing = createTiming({
    stored: settings.timing, now, save: (next) => change({ timing: next }),
    onChange: (hasOpened) => {
      show(withoutCount(state))
      if (hasOpened) copyNew(items())
    },
  })
  let state: SignalState = { status: 'off', undelivered: 0, timing: timing.state() }
  const open = (): Conversation | undefined => store.conversations().find((c) => hasSignal(c) && !c.closed)

  /** Whether something may still go to the phone: only from the conversation Signal is in, since it joined, and only while the message exists. */
  const mayLeave = ({ kind, chat, at, item }: SignalRow, all: Item[]): boolean =>
    kind === 'notice' || (kind === 'elsewhere' && at >= (settings.paired ?? '') && all.some((i) => i.id === item)) || (kind !== 'elsewhere' && kind !== 'phone' && open()?.id === chat && at >= (settings.joined[chat] ?? '9') && (kind === 'page' || all.some((i) => i.id === item)))
  const failed = (): SignalRow[] => {
    const rows = store.signalMessagesIn('failed').filter((r) => r.kind !== 'notice')
    const all = rows.length > 0 ? items() : []
    return rows.filter((r) => mayLeave(r, all))
  }
  const undelivered = () => failed().length

  /** What is said between EverTower and the phone alone, or what the phone wrote and nobody got. */
  const itemOf = ({ key, kind, chat, at, text, state: s, reason }: SignalRow): Item | null => {
    if (kind !== 'page' && (kind !== 'phone' || s === 'passed')) return null
    const base = { id: signalItemId(key), kind: 'within' as const, via: 'reply' as const, at, dateOnly: false, summary: null, delivery: null, edited: false, forYou: null, chat }
    const phone = { type: 'outside' as const, name: SIGNAL_NAME }
    if (kind === 'phone') return { ...base, from: phone, to: { type: 'you' }, text: reason ? `${text}\n\n(${reason})` : text, outgoing: null }
    return { ...base, from: { type: 'you' }, to: phone, text, outgoing: { state: s === 'waiting' ? 'sending' : s === 'sending' || s === 'sent' || s === 'failed' ? s : 'unknown', reason, urgent: false, answers: null } }
  }
  const showRow = (key: string) => {
    const row = store.signalMessage(key)
    const item = row && itemOf(row)
    emit({ type: 'items', items: item ? [item] : [], removed: item ? [] : [signalItemId(key)] })
  }
  const add = (row: Pick<SignalRow, 'key' | 'kind' | 'chat' | 'text' | 'state'> & Partial<SignalRow>): boolean => {
    const isNew = store.addSignalMessage({ at: iso(), reason: null, stamps: [], item: null, ...row })
    if (isNew) showRow(row.key)
    return isNew
  }
  const setRow = (key: string, ...rest: [SignalRow['state'], (string | null)?, number[]?]) => {
    store.setSignalMessage(key, ...rest)
    showRow(key)
  }

  // Nobody knows whether these arrived, and sending them again by itself could double them.
  for (const r of store.signalMessagesIn('sending')) store.setSignalMessage(r.key, 'failed', 'EverTower stopped while it was being sent, so it may have arrived.', r.stamps)
  for (const r of store.signalMessagesIn('waiting').filter((r) => r.kind === 'phone')) store.setSignalMessage(r.key, 'received', 'Not passed on, because EverTower stopped. Send it again if it still holds.')

  const lose = (problem: string) => {
    run++
    void cli.stop()
    change({ changed: true })
    show({ status: 'changed', problem })
  }
  const CHANGED = 'The safety number of your phone has changed, as after a new phone or a new installation of Signal. Nothing is sent until you connect it again.'

  /** What the user has asked to send again goes out whatever they are doing. */
  const again = new Set<string>()
  let isPumping = false
  /** Sends what waits, one after the other, so that everything arrives in its order. */
  const pump = async (): Promise<void> => {
    if (isPumping) return
    isPumping = true
    try {
      for (let row = nextRow(); row; row = nextRow()) await sendRow(row)
    } finally {
      isPumping = false
    }
  }
  const nextRow = () => (state.status === 'on' && settings.phone ? store.nextSignalMessage() : undefined)
  const sendRow = async (row: SignalRow): Promise<void> => {
    const { key, text } = row
    const { phone } = settings
    // The user may have closed the conversation or removed the message while it waited.
    const isCopy = row.kind === 'copy' || row.kind === 'elsewhere'
    if (!mayLeave(row, isCopy ? items() : [])) return setRow(key, row.kind === 'page' ? 'failed' : 'dropped', 'Signal left this conversation before it was sent.')
    // The user is back, and sees it on the page.
    if (isCopy && !timing.isOpen() && !again.has(key)) return setRow(key, 'dropped', 'You were using EverTower again before it was sent.')
    again.delete(key)
    store.trySignalMessage(key)
    setRow(key, 'sending', null, row.stamps)
    // Parts of an earlier try may be on the phone too, and can be replied to.
    const stamps = [...row.stamps]
    try {
      for (const part of inParts(withoutSecrets(text))) {
        const { timestamp } = z.object({ timestamp: z.number() }).parse(await cli.call('send', { recipient: [phone], message: part }))
        stamps.push(timestamp)
      }
      setRow(key, 'sent', null, stamps)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (error instanceof SignalError && !error.unknown && stamps.length === row.stamps.length) store.undoSignalTry(key, row.tried ?? null)
      const isPart = stamps.length > row.stamps.length ? ' Only its beginning arrived.' : ''
      setRow(key, 'failed', error instanceof SignalError && error.unknown ? `Signal CLI didn’t say whether it arrived.${isPart}` : `Signal couldn’t deliver it.${isPart}`, stamps)
      if (/untrusted/i.test(message)) lose(CHANGED)
      else if (state.undelivered !== undelivered()) show(withoutCount(state))
    }
  }
  const withoutCount = ({ undelivered: _, ...rest }: SignalState) => rest

  let notices = 0
  /** Something the user has to know on the phone. What is about an earlier phone isn't for the next one. */
  const tell = (text: string, phone = settings.phone) => {
    if (phone === null || phone !== settings.phone) return
    add({ key: `notice:${now()}-${++notices}`, kind: 'notice', chat: '', text: `EverTower: ${text}`, state: 'waiting' })
    void pump()
  }

  /** What an item is on the phone, or null when it stays here. */
  const copyOf = (item: Item, nameOf: (id: string) => string, isAnswered: boolean): { key: string; text: string } | null => {
    if (item.from.type === 'person' && item.to?.type === 'you') return { key: `copy:${item.id}`, text: `${nameOf(item.from.personId)}: ${plainText(item.text)}` }
    if (item.from.type !== 'you' || item.to?.type !== 'person' || !item.outgoing || isFromPhone(item.id) || NOTES.some((n) => item.id.startsWith(n))) return null
    if ((item.outgoing.state === 'sending' && !isAnswered) || item.outgoing.state === 'failed') return null
    // Every agent has its own copy of the user's message.
    return { key: `copy:${item.id.slice(0, -item.to.personId.length - 1)}`, text: `${OWN_COPY}${item.text}` }
  }
  /** What is for the user in all other conversations. */
  const copyElsewhere = (among: Item[]): boolean => {
    const chat = open()
    const people = known()
    const here = membersOf(chat)
    return among.filter((i) => isForUser(i) && (i.chat === undefined || i.chat !== chat?.id) && i.at > (settings.paired ?? '') && timing.lets(i)).toSorted((a, b) => a.at.localeCompare(b.at)).filter((item) => {
      const person = people.find((p) => item.from.type === 'person' && p.id === item.from.personId)
      if (!person || (item.forYou !== 'open' && now() - Date.parse(item.at) > TOO_LATE_MS)) return false
      // It may have been sent while Signal was in its conversation.
      if (store.signalMessage(`copy:${item.id}`) || store.signalMessage(`${ANSWERED}${item.id}`)) return false
      const isOnlyHere = here.length === 1 && here[0]!.id === person.id
      // Who answers that soon is still being read in the session.
      if (item.typedAt !== undefined && !summaryIn(item.text) && Date.parse(item.at) - Date.parse(item.typedAt) < QUICK_ANSWER_MS) return false
      const { text, isWhole } = elsewhereText(item, person.name, plainText, !isOnlyHere)
      return add({ key: `${isWhole ? 'copy:' : ANSWERED}${item.id}`, kind: 'elsewhere', chat: item.chat ?? '', text, item: item.id, state: 'waiting' })
    }).length > 0
  }
  const copyNew = (among: Item[]) => {
    if (!settings.phone || !timing.isOpen()) return
    const isNew = [copyHere(among), copyElsewhere(among)]
    if (isNew.includes(true)) void pump()
  }
  /** Passes on what is new in the conversation Signal is in. */
  const copyHere = (among: Item[]): boolean => {
    const chat = open()
    const since = chat && settings.joined[chat.id]
    if (!chat || !since || isOnlySignal(chat)) return false
    const people = store.people()
    const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? 'Someone'
    const writers = new Set(among.flatMap((i) => (i.chat === chat.id && i.from.type === 'person' ? [i.from.personId] : [])))
    // Whoever answers has got the message, even when the courier hasn't come back yet. So the phone has it before the answer.
    const isAnswered = (i: Item) => i.outgoing?.state === 'sending' && i.to?.type === 'person' && writers.has(i.to.personId)
    const pending = writers.size > 0 ? items().filter((i) => i.chat === chat.id && isAnswered(i)) : []
    const copies = [...among, ...pending].filter((i) => i.chat === chat.id && i.at > since && timing.lets(i)).toSorted((a, b) => a.at.localeCompare(b.at)).flatMap((item) => {
      const copy = copyOf(item, nameOf, isAnswered(item))
      return copy ? [{ ...copy, item: item.id }] : []
    })
    const added = copies.filter(({ key, text, item }) => add({ key, kind: 'copy', chat: chat.id, text, item, state: 'waiting' }))
    return added.length > 0
  }
  interface Unreached { person: Person; why: string }
  /** The session of a member that gets a message: where the work is, or the one that is woken. */
  const receiverFor = (person: Person): Receiver | Unreached => {
    const s = states().find((x) => x.personId === person.id)
    if (s?.roleProblem) return { person, why: 'the role isn’t active at the moment' }
    if (!s || s.sessions.length === 0) return s?.asleep ? { personId: person.id, session: s.asleep.name, wake: s.asleep.sessionId } : { person, why: 'not running' }
    return { personId: person.id, session: s.consoles?.find((c) => c.status === 'working')?.name ?? s.sessions[0]! }
  }
  const sayUnreached = ({ person, why }: Unreached): string => `${person.name} didn’t get it: ${why}.`
  /** The last message from the phone to each agent, so that “No, wait” never overtakes what it is about. */
  const lastTo = new Map<string, Promise<unknown>>()
  const startOf = (text: string) => `“${text.slice(0, 80)}${text.length > 80 ? '…' : ''}”`
  /** Conversations that Signal left because the phone asked for another one. */
  const left = new Set<string>()
  /** Gives a message from the phone to the agents it is for. */
  const passOn = async (chat: Conversation, text: string, sentAt: number, quoted: number | undefined, /** Whom it speaks to, when that is known already. */ only?: Person[], /** An answer to a message from another conversation. */ reply?: { quote: string; answers: string | null }): Promise<void> => {
    const key = `phone:${sentAt}`
    const { phone } = settings
    const own = connection
    const refuse = (reason: string) => { setRow(key, 'received', `Not passed on. ${reason}`); tell(`your message ${startOf(text)} wasn’t passed on. ${reason}`, phone) }
    const members = store.people().filter((p) => chat.members.includes(p.id) && !p.former && !p.candidate)
    const isNamed = only !== undefined || text.trimStart().startsWith('@')
    if (members.length === 0) return refuse(`Nobody is left in “${chat.name}”.`)
    const about = quoted === undefined ? undefined : store.signalMessageAt(quoted)
    const item = items().find((i) => i.id === about?.item)
    const asker = item?.from.type === 'person' ? item.from.personId : undefined
    if (!reply && about && (about.kind === 'copy' || about.kind === 'phone') && about.chat !== chat.id) return refuse('You replied to a message of another conversation.')
    // A “yes” to one message must never reach the others.
    if (!reply && quoted !== undefined && !isNamed && about?.kind !== 'phone' && !item) return refuse('EverTower can’t tell whose message you replied to. Begin with a name, like @Marina.')
    const found = only ? { to: members.filter((p) => only.some((o) => o.id === p.id)) } : addressedAt(text, members)
    if ('unknown' in found) return refuse(`Nobody in “${chat.name}” is called ${found.unknown}.`)
    const to = asker === undefined || isNamed ? found.to : members.filter((p) => p.id === asker)
    if (to.length === 0) return refuse('The agent you replied to is no longer in this conversation.')
    const before = to.map((p) => lastTo.get(p.id))
    let finish = () => {}
    const turn = new Promise<void>((done) => { finish = done })
    to.forEach((p) => lastTo.set(p.id, turn))
    await Promise.all(before)
    try {
      await deliver(to)
    } finally {
      finish()
    }

    async function deliver(to: Person[]): Promise<void> {
      if (own !== connection) return refuse('Signal was disconnected before its turn.')
      // What the phone wrote before it asked for another conversation is still for this one.
      const isStillFor = left.has(chat.id) && store.conversations().some((c) => c.id === chat.id && !c.closed)
      if (!reply && open()?.id !== chat.id && !isStillFor) return refuse('Signal has left the conversation.')
      const receivers = to.map(receiverFor)
      const reached = receivers.filter((r): r is Receiver => !('why' in r))
      const problems = receivers.filter((r): r is Unreached => 'why' in r)
      if (reached.length === 0) return refuse(problems.map(sayUnreached).join(' '))
      const id = phoneMessageId(sentAt)
      const isAnswer = item?.forYou === 'open' && !about?.key.startsWith(ANSWERED) && reached.some((r) => r.personId === asker)
      try {
        const sending = send({ id, to: reached, text: reply ? reply.quote + text : text, urgent: false, answers: reply ? reply.answers : isAnswer ? item.id : null, ...(chat.id !== '' && { chat: chat.id }), ...(problems.length > 0 && { waits: problems.map((p) => p.person.id) }) })
        setRow(key, 'passed')
        await sending
      } catch (error) {
        return refuse(error instanceof Error ? error.message : String(error))
      }
      const nameOf = (person: string) => members.find((p) => p.id === person)?.name ?? person
      const lost = store.outgoingOf(id).filter((o) => o.state === 'failed' || o.state === 'unknown').map((o) => `${nameOf(o.to)} ${o.state === 'failed' ? 'didn’t get it' : 'may not have got it'}. ${o.reason ?? ''}`.trim())
      if (problems.length + lost.length > 0) tell([...problems.map((p) => `${p.person.name} gets it later: ${p.why}.`), ...lost].join(' '), phone)
    }
  }

  const without = (id: string) => Object.fromEntries(Object.entries(settings.asked).filter(([key]) => key !== id))
  const checkCode = (from: string, text: string) => {
    if (!pairing || !/^\d{6}$/.test(text.trim())) return
    if (now() > pairing.until) return endPairing('The code is no longer valid.')
    if (text.trim() !== pairing.code) {
      pairing.tries++
      if (pairing.tries >= CODE_TRIES) endPairing('There were too many wrong codes.')
      return
    }
    clearTimeout(pairing.timer)
    pairing = null
    const chat = open()
    // Nothing from the time without a phone is sent now.
    change({ phone: from, changed: false, paired: iso(), ...(chat && { joined: { ...settings.joined, [chat.id]: iso() }, asked: without(chat.id) }) })
    show({ status: 'on' })
    tell(chat ? `connected. You are in the conversation “${chat.name}”.` : `connected. ${CHOOSE}`)
  }
  const endPairing = (problem: string) => {
    clearTimeout(pairing?.timer)
    pairing = null
    run++
    void cli.stop()
    show({ status: 'off', problem })
  }

  const showCode = () => { if (pairing) show({ status: 'pairing', code: pairing.code, until: iso(pairing.until) }) }
  /** Signal CLI holds back what someone it knows writes with a new safety number, until that is accepted and it starts again. Only the code connects a phone, so this gives nobody access. */
  const acceptNumber = async (from: string): Promise<void> => {
    const { account } = settings
    if (!pairing || !account || pairing.accepted.has(from) || pairing.accepted.size >= MOST_ACCEPTED) return
    pairing.accepted.add(from)
    const own = pairing
    await cli.call('trust', { recipient: from, trustAllKnownKeys: true }).catch(() => undefined)
    if (pairing === own) await launch(account, showCode)
  }

  /** Whom the phone can choose. */
  const known = (): Person[] => store.people().filter((p) => !p.former && !p.candidate)
  const membersOf = (chat: Conversation | undefined): Person[] => known().filter((p) => chat?.members.includes(p.id))
  const namesOf = (people: Person[]) => list.format(people.map((p) => p.name))
  const unreachable = (people: Person[]): string => {
    const away = people.filter((p) => 'why' in receiverFor(p))
    return away.length > 0 ? ` Can’t be reached now: ${namesOf(away)}.` : ''
  }
  const welcome = (chat: Conversation) => {
    if (isOnlySignal(chat)) return tell(`this is now the conversation “${chat.name}”.`)
    const members = membersOf(chat)
    const hint = members.length > 1 ? ` Begin with a name, like @${members[0]!.name.split(' ')[0]}, or reply to a message, to write to only one of them.` : ''
    const own = chat.name === nameFor(members) ? '' : `, in “${chat.name}”`
    tell(`you are now talking with ${namesOf(members)}${own}.${hint}${unreachable(members)}`)
  }
  /** Like the name that the page suggests. */
  const nameFor = (people: Person[]) => [SIGNAL_NAME, ...people.map((p) => p.name)].join(' and ')
  /** Signal is only in one conversation at a time, because the phone has one chat for everything. It leaves the others, which stay with their agents. */
  const enter = (chat: Conversation, /** When the phone asked for it. */ asked?: number) => {
    const before = settings.last ?? open()?.id
    left.delete(chat.id)
    const isMove = before !== undefined && before !== chat.id
    if (isMove && asked !== undefined) left.add(before)
    else if (isMove) left.delete(before)
    for (const c of store.conversations().filter((c) => c.id !== chat.id && hasSignal(c))) {
      store.saveConversation(isOnlySignal(c) ? { ...c, closed: true } : { ...c, members: (c.members as string[]).filter((m) => m !== SIGNAL) })
    }
    change({ joined: { ...settings.joined, [chat.id]: iso() }, asked: { ...without(chat.id), ...(asked !== undefined && { [chat.id]: iso(asked) }) }, last: chat.id, ...(isMove && { before }) })
    show(withoutCount(state))
  }
  /** What is written right after the request is already for the new conversation. */
  const moveTo = (chat: Conversation, sentAt: number) => {
    enter(chat, sentAt)
    store.saveConversation(chat)
    emit({ type: 'conversations', conversations: store.conversations() })
    welcome(chat)
  }
  /** The open conversation with exactly these people, or a new one. */
  const chatWith = (people: Person[]): Conversation => {
    const isExactly = (c: Conversation) => {
      const members = isChat(c) ? (c.members as string[]).filter((m) => m !== SIGNAL) : []
      return members.length === people.length && people.every((p) => members.includes(p.id))
    }
    const found = store.conversations().filter((c) => !c.closed && isExactly(c))
    const current = found.find(hasSignal)
    if (current) return current
    const latest = found.toSorted((a, b) => (settings.joined[b.id] ?? '').localeCompare(settings.joined[a.id] ?? ''))[0]
    const ids = people.map((p) => p.id)
    return latest ? { ...latest, members: [SIGNAL, ...(latest.members as string[])] } : { id: randomUUID(), name: nameFor(people), members: [SIGNAL, ...ids], updates: 'none' }
  }
  const talkTo = (people: Person[], sentAt: number) => {
    const chat = chatWith(people)
    if (chat.id === open()?.id) return tell(`you are already talking with ${namesOf(people)}.${unreachable(people)}`)
    moveTo(chat, sentAt)
  }
  const notClear = (names: string[]) => tell(`it isn’t clear who ${list.format(names)} is, so nothing has changed. You can talk to: ${namesOf(known())}. Write the whole name if two have the same first name.`)
  /** “Hey Max” to someone who isn't in the conversation: Signal moves there, and takes the message along. */
  const greet = (people: Person[], text: string, sentAt: number, tooOld: string | null): void => {
    const away = people.map(receiverFor).filter((r) => 'why' in r).map(sayUnreached)
    const reason = tooOld ? `it ${tooOld}` : away.length === people.length ? away.join(' ') : null
    const chat = reason === null ? chatWith(people) : open()
    if (!add({ key: `phone:${sentAt}`, kind: 'phone', chat: chat?.id ?? '', text, state: reason === null ? 'waiting' : 'received', ...(reason !== null && { reason: `Not passed on. ${reason}` }) })) return
    if (tooOld) return refuseOld(text, tooOld)
    if (reason !== null || !chat) return tell(`${reason ?? 'your message wasn’t passed on.'}${chat ? ' You are still in the same conversation.' : ''}`)
    moveTo(chat, sentAt)
    void passOn(chat, text, sentAt, undefined, people).catch((error) => console.error(error))
  }
  const refuseOld = (text: string, tooOld: string) => tell(`this message ${tooOld} and wasn’t passed on: ${startOf(text)} Send it again if it still holds.`)
  const goBack = (sentAt: number) => {
    const { closed, ...chat } = store.conversations().find((c) => c.id === settings.before) ?? { id: '', name: '', members: [], updates: 'none' as const }
    // A chat with only Signal is closed when Signal leaves it. Others were closed by the user.
    const isAlone = hasSignal(chat) && isOnlySignal(chat)
    if (chat.id === '' || (closed && !isAlone) || (!isAlone && membersOf(chat).length === 0)) return tell('there is no earlier conversation to go back to. Write “Hey” and a name.')
    moveTo(isAlone ? chat : { ...chat, members: [SIGNAL, ...(chat.members as string[]).filter((m) => m !== SIGNAL)] }, sentAt)
  }
  /** Does what the phone asks EverTower itself. No agent gets it. */
  const obey = (command: PhoneCommand<Person>, sentAt: number): void => {
    if (command.type === 'talk') return talkTo(command.to, sentAt)
    if (command.type === 'back') return goBack(sentAt)
    if (command.type === 'unclear') return notClear(command.names)
    const here = membersOf(open())
    const others = known().filter((p) => !here.some((h) => h.id === p.id) && !('why' in receiverFor(p)))
    tell(`you are ${here.length > 0 ? `talking with ${namesOf(here)}` : 'not talking with any agent'}.${others.length > 0 ? ` You can also write “Hey” and a name: ${namesOf(others)}.` : ''}${unreachable(known())}`)
  }

  /** A reply to a message from another conversation goes back there, whatever Signal is in now. */
  const answerElsewhere = (about: SignalRow, text: string, sentAt: number, quoted: number): void => {
    const item = items().find((i) => i.id === about.item)
    const person = known().find((p) => item?.from.type === 'person' && p.id === item.from.personId)
    const tooOld = now() - sentAt > TOO_LATE_MS ? 'arrived more than an hour late' : null
    const place = store.conversations().find((c) => c.id === item?.chat && isChat(c) && !c.closed)
    const reason = !item || !person ? 'The message you replied to no longer exists.' : tooOld && `It ${tooOld}.`
    if (!add({ key: `phone:${sentAt}`, kind: 'phone', chat: place?.id ?? '', text, state: reason ? 'received' : 'waiting', ...(reason && { reason: `Not passed on. ${reason}` }) })) return
    if (tooOld) return refuseOld(text, tooOld)
    if (!item || !person) return tell(`your message ${startOf(text)} wasn’t passed on. ${reason}`)
    const isWhole = !about.key.startsWith(ANSWERED)
    const reply = { quote: isWhole ? quoteOf(item) : quoteOfShown(about.text), answers: isWhole && item.forYou === 'open' ? item.id : null }
    void passOn(place ?? { id: '', name: person.name, members: [person.id], updates: 'none' }, text, sentAt, quoted, [person], reply).catch((error) => console.error(error))
  }
  /** Why a message that isn't a reply could be meant for someone else: the last one on the phone came from another conversation. */
  const unclearFor = (here: Person[]): string | null => {
    const last = store.lastSignalCopy(settings.paired ?? '')
    if (last?.kind !== 'elsewhere') return null
    const item = items().find((i) => i.id === last.item)
    const writer = known().find((p) => item?.from.type === 'person' && p.id === item.from.personId)
    if (writer && here.length === 1 && here[0]!.id === writer.id) return null
    return `The last message was from ${writer ? `${writer.name}, in ` : ''}another conversation.`
  }

  /** Signal CLI may pass on what has waited before it says that it is ready. */
  let early: Received[] = []
  const onMessage = (received: Received): void => {
    if (state.status === 'starting' && settings.phone && received.envelope.sourceUuid === settings.phone) early.push(received)
    else take(received)
  }
  const take = ({ envelope: { sourceUuid: from, dataMessage, editMessage }, exception }: Received): void => {
    if (!from) return
    if (exception) {
      if (!/UntrustedIdentity/.test(exception.type)) return
      if (pairing) void acceptNumber(from).catch((error) => console.error(error))
      else if (from === settings.phone) lose(CHANGED)
      return
    }
    const message = dataMessage ?? editMessage?.dataMessage
    if (!message || message.groupInfo || message.storyContext || message.viewOnce) return
    if (pairing) return checkCode(from, message.message ?? '')
    if (from !== settings.phone || state.status !== 'on') return
    timing.wrote()
    if (editMessage) return tell('an edited message isn’t passed on. Send the new version as a new message.')
    const files = message.attachments ?? []
    const text = message.message?.trim() ?? ''
    // Its text is only the beginning, and the rest is a file.
    if (files.some((f) => f.contentType?.startsWith(LONG_TEXT)) || text.length > LONGEST_TEXT) return tell('your message is too long and wasn’t passed on. Send it in several parts.')
    if (text === '') return files.length > 0 ? tell('pictures, files and voice messages aren’t passed on. Please write a text.') : undefined
    const sentAt = message.timestamp
    const about = message.quote ? store.signalMessageAt(message.quote.id) : undefined
    if (about?.kind === 'elsewhere') {
      answerElsewhere(about, text, sentAt, message.quote!.id)
      return files.length > 0 ? tell('only the text was passed on, not the files.') : undefined
    }
    const chat = open()
    const isLate = now() - sentAt > TOO_LATE_MS
    // It was meant for the conversation Signal was in then.
    const isBefore = chat !== undefined && iso(sentAt) < (settings.asked[chat.id] ?? settings.joined[chat.id] ?? '9')
    const tooOld = isLate ? 'arrived more than an hour late' : isBefore ? `was written before Signal joined “${chat.name}”` : null
    // A reply is always for the agent it answers.
    const command = message.quote ? null : phoneCommand(text, known())
    if (command) {
      // Signal may deliver a message again.
      if (!add({ key: `phone:${sentAt}`, kind: 'phone', chat: chat?.id ?? '', text, state: 'passed' })) return
      return tooOld ? refuseOld(text, tooOld) : obey(command, sentAt)
    }
    const here = membersOf(chat)
    const greeted = message.quote ? null : greetedAt(text, known(), here)
    if (greeted && 'unclear' in greeted) {
      if (add({ key: `phone:${sentAt}`, kind: 'phone', chat: chat?.id ?? '', text, state: 'received', reason: 'Not passed on. The name isn’t clear.' })) notClear([greeted.unclear])
      return
    }
    if (greeted && !greeted.to.every((p) => here.some((h) => h.id === p.id))) {
      greet(greeted.to, text, sentAt, tooOld)
      return files.length > 0 ? tell('only the text was passed on, not the files.') : undefined
    }
    if (!chat) return tell(`Signal isn’t in a conversation, so nobody got your message. ${CHOOSE}`)
    const reason = isOnlySignal(chat) ? null : tooOld
    // Signal may deliver a message again.
    if (!add({ key: `phone:${sentAt}`, kind: 'phone', chat: chat.id, text, state: reason || isOnlySignal(chat) ? 'received' : 'waiting', ...(reason && { reason: `Not passed on, because it ${reason}.` }) })) return
    if (files.length > 0) tell('only the text was passed on, not the files.')
    if (isOnlySignal(chat)) return
    if (reason) return refuseOld(text, reason)
    // Only a reply to a message of this conversation, or a name, says clearly who is meant.
    const why = about?.kind === 'copy' || greeted || text.startsWith('@') ? null : unclearFor(here)
    if (why) {
      setRow(`phone:${sentAt}`, 'received', `Not passed on. ${why}`)
      return tell(`your message ${startOf(text)} wasn’t passed on. ${why} Reply to that message to answer it, or begin with a name or @all to write to “${chat.name}”.`)
    }
    void passOn(chat, text, sentAt, message.quote?.id, greeted?.to).catch((error) => console.error(error))
  }

  /** Starts Signal CLI, and goes on once it answers. */
  const launch = async (account: string, then: () => Promise<void> | void): Promise<void> => {
    clearTimeout(retry)
    const own = ++run
    const isCurrent = () => own === run && !isEnded
    const fail = (problem: string) => {
      if (!isCurrent()) return
      run++
      void cli.stop()
      if (pairing || !settings.phone) return endPairing(problem)
      show({ status: 'down', problem })
      retry = setTimeout(() => void resume(account), retryAfter)
      retryAfter = Math.min(retryAfter * 2, LONGEST_RETRY_MS)
    }
    show({ status: 'starting' })
    await cli.stop()
    if (!isCurrent()) return
    cli.start(account, {
      onMessage: (m) => { if (isCurrent()) onMessage(m) },
      onEnd: () => fail('Signal CLI has stopped. EverTower tries again by itself.'),
      onBusy: () => fail('Another program is using this Signal account. Close it first.'),
    })
    try {
      await cli.call('version')
      if (!isCurrent()) return
      await then()
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error))
    }
  }
  const resume = (account: string) => launch(account, () => {
    retryAfter = FIRST_RETRY_MS
    show({ status: 'on' })
    const waited = early
    early = []
    waited.forEach(take)
    copyNew(items())
    void pump()
  })

  /** What waits was meant for the phone of before. The next one may be another. */
  const dropWaiting = () => {
    for (const r of store.signalMessagesIn('waiting').filter((r) => r.kind !== 'phone')) setRow(r.key, r.kind === 'page' ? 'failed' : 'dropped', 'Signal was disconnected.', r.stamps)
  }

  /** What the last check found wrong. Other problems stay on the page. */
  let found: string | undefined
  /** Says what has to be set up before a phone can be connected. Nothing waits for it, and nothing needs Signal. */
  const check = async (): Promise<void> => {
    if (state.status !== 'off') return
    const own = run
    const result: Pick<SignalState, 'missing' | 'problem'> = await cli.accounts().then(
      (accounts) => (accounts.length === 0 ? { missing: 'number' } : {}),
      (error: unknown) => (error instanceof SignalError && error.missing ? { missing: error.missing } : { problem: error instanceof Error ? error.message : String(error) }),
    )
    // The user has connected or cancelled something in the meantime.
    if (own !== run || state.status !== 'off') return
    const { missing: _, problem, ...rest } = withoutCount(state)
    const earlier = problem !== undefined && problem !== found ? { problem } : {}
    found = result.problem
    show({ ...rest, ...earlier, ...result })
  }

  const service = {
    check,
    state: (): SignalState => state,
    items: (): Item[] => store.signalMessages().flatMap((r) => itemOf(r) ?? []),
    subscribe(fn: (event: TowerEvent) => void): () => void {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    /** Goes on with the phone that was connected before. */
    start(): void {
      timing.start()
      if (settings.changed && settings.phone) show({ status: 'changed', problem: CHANGED })
      else if (settings.account && settings.phone) void resume(settings.account)
      else void check()
    },
    async stop(): Promise<void> {
      isEnded = true
      timing.stop()
      clearTimeout(retry)
      clearTimeout(pairing?.timer)
      await cli.stop()
    },
    /** Shows a code that the user sends from the phone. Until then nobody is listened to. */
    async connect(chosen?: string): Promise<void> {
      if (state.status === 'starting') throw new SignalRefused('Signal is just starting. Try again in a moment.')
      const accounts = await cli.accounts().catch((error: Error) => { throw new SignalRefused(error.message) })
      if (accounts.length === 0) throw new SignalRefused('Signal CLI has no account yet. The installation guide says how to register one.')
      if (chosen !== undefined && !accounts.includes(chosen)) throw new SignalRefused('Signal CLI doesn’t have this account.')
      const account = chosen ?? (accounts.length === 1 ? accounts[0] : undefined)
      if (!account) return show({ status: 'off', accounts })
      const before = settings.phone
      clearTimeout(pairing?.timer)
      pairing = null
      early = []
      change({ account, phone: null, changed: false })
      dropWaiting()
      return launch(account, async () => {
        const own = run
        // The same phone may have a new safety number. It still has to send the code.
        if (before) await cli.call('trust', { recipient: before, trustAllKnownKeys: true }).catch(() => undefined)
        // Cancelled, or started again, in the meantime.
        if (own !== run) return
        const code = newCode()
        const until = now() + CODE_VALID_MS
        pairing = { code, until, tries: 0, accepted: new Set(), timer: setTimeout(() => endPairing('The code is no longer valid.'), CODE_VALID_MS) }
        showCode()
      })
    },
    /** Nothing is sent or received any more, and the phone is forgotten. The account stays in Signal CLI. */
    async disconnect(): Promise<void> {
      run++
      clearTimeout(retry)
      clearTimeout(pairing?.timer)
      pairing = null
      change({ phone: null, changed: false })
      dropWaiting()
      show({ status: 'off' })
      await cli.stop()
    },
    hasPhone: (): boolean => settings.phone !== null,
    /** Moves Signal to this conversation, which is saved afterwards. */
    joins(chat: Conversation): void {
      if (!settings.phone) throw new SignalRefused('Connect Signal first.')
      enter(chat)
      welcome(chat)
    },
    /** From the page, in a conversation with only Signal. */
    write({ id, chat: chatId, text }: { id: string; chat: string; text: string }): void {
      const chat = open()
      if (chat?.id !== chatId || !isOnlySignal(chat)) throw new SignalRefused('Signal isn’t in this conversation any more.')
      if (!settings.phone) throw new SignalRefused('Connect Signal first.')
      add({ key: `page:${id}`, kind: 'page', chat: chatId, text, state: 'waiting' })
      void pump()
    },
    /** Sends everything again that didn't get through. */
    again(): void {
      if (state.status !== 'on') throw new SignalRefused('Signal isn’t connected at the moment.')
      for (const r of failed()) {
        again.add(r.key)
        setRow(r.key, 'waiting', null, r.stamps)
      }
      show(withoutCount(state))
      void pump()
    },
    /** The user has done something on the page. */
    used: timing.used,
    setTiming: timing.set,
    /** Has to be told what is new or different, to pass it on. */
    itemsChanged: copyNew,
    /** The conversation Signal is in, if any. */
    conversation: open,
  }
  return service
}
