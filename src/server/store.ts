import { randomUUID } from 'node:crypto'
import { chmodSync, closeSync, mkdirSync, openSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { agentNameOf, DEFAULT_ROLES, FIRST_ROLE_IDS, isSameRole } from '../shared/roles.ts'
import type { AgentFile } from './agentFiles.ts'
import type { Assignment, Conversation, Outgoing, Person, Role } from '../shared/types.ts'
import type { Config } from './config.ts'
import { characterFor } from '../shared/characters.ts'
import type { InboxNote } from './inbox.ts'
import { withAdded } from './roster.ts'
import type { AddedRow, Found, OwnedSession, Succession } from './roster.ts'
import type { Tool } from '../shared/tools.ts'
import type { TrashEntry } from '../shared/trash.ts'
import type { Step, Workflow } from '../shared/workflows.ts'
import type { RoleContent } from '../shared/imports.ts'
import type { Group } from '../shared/groups.ts'
import type { TaskRequest } from '../shared/requests.ts'
import type { TaskStep } from '../shared/steps.ts'
import type { Task, TaskStatus } from '../shared/tasks.ts'
import type { Position } from './tail.ts'

/** Facts as read from the files. Everything shown on the page is derived from these. */
export interface SessionRow { id: string; cwd: string | null; agent: string | null; names: string[] }
export interface SendRow { toolUseId: string; sessionId: string; at: string; to: string; text: string; summary: string | null; ok: boolean | null; msgId: string | null }
export interface ReceiptRow { key: string; sessionId: string; at: string; msgId: string | null; fromAddress: string; fromName: string | null; text: string }
export interface RecapRow { recordId: string; sessionId: string; at: string; text: string }
export interface ClosingRow { recordId: string; sessionId: string; at: string; text: string }
export interface NoteRow { id: string; repo: string; section: InboxNote['section']; text: string; at: string; dateOnly: boolean; edited: boolean }
/** A colleague briefs a new coordinator. `asked` is when the colleague got the request. */
/** Who leaves, takes over or is told, and whether that has happened. */
export interface ReplacementPart { person: string; part: 'leaves' | 'takes over' | 'told'; /** When they got their message. */ asked: string | null; /** Has handed over. */ done: boolean; tries: number }
/** A change of the team that the user has confirmed. */
export interface ReplacementRow { id: string; successor: string; at: string; state: 'handover' | 'news' | 'done' | 'cancelled'; parts: ReplacementPart[] }
export interface BriefingRow { person: string; colleague: string; at: string; asked: string | null; done: boolean; tries: number }
/** From one agent to another, passed on by EverTower. */
export interface LetterRow { id: string; /** Of the sender. */ session: string; from: string; to: string; at: string; text: string; /** As it was passed on, with what EverTower wrote around it. */ sent: string | null; state: 'waiting' | 'sending' | 'sent' | 'failed' | 'unknown'; tries: number; /** Only in a conversation with a candidate. */ chat?: string | null }
/** A colleague in the conversation with a candidate: still to be asked, asked, has answered, or the candidate knows the answer. */
export interface GuestRow { person: string; state: 'new' | 'asked' | 'answered' | 'done'; at: string; tries: number }
export interface TouchRow { sessionId: string; at: string }
/** A message the user wrote. "read" is never stored: it follows from the receipts. */
export interface OutgoingRow extends Outgoing { id: string; at: string; /** Person id */ to: string; text: string; msgId: string | null
  /** Name of the session that got it. Missing in older rows. */
  session?: string
  /** What EverTower added about the agent and the team. */
  intro?: string
  /** Which helpers of the project's workflow were due. */
  due?: string
  /** The conversation it was written in. */
  chat?: string
  /** Names of the others who got it in that conversation. */
  also?: string
  /** Signal was in that conversation, so the agent was asked for a short answer. */
  phone?: boolean
  /** When the user removed it. It is kept to recognise the copy its agent received. */
  removedAt?: string
  /** Set for a note to an agent about a message that was removed or is being edited: the id of that message. */
  removes?: string
  /** Set for a new version of a message its agent had got: how the old one began. */
  replaces?: string
  /** Since when the user has been writing a new version. */
  editingAt?: string
  /** The message that brought it to someone who couldn't be reached before. It has no copy of its own in the session. */
  carrier?: string
  /** It may not have been meant for them: found later, in a conversation from before messages waited. */
  background?: boolean
}
export interface Facts {
  sessions: SessionRow[]; subagents: Set<string>; sends: SendRow[]; receipts: ReceiptRow[]
  recaps: RecapRow[]; notes: NoteRow[]; touches: TouchRow[]; closings: ClosingRow[]; /** When the user wrote in a console. */ typed: TouchRow[]; outgoing: OutgoingRow[]
  /** What EverTower passed on in a conversation with a candidate. */
  meetingLetters: Pick<LetterRow, 'id' | 'chat' | 'to'>[]
}

/** What went between EverTower and the phone. "phone" was written there, "page" in a conversation with only Signal, "copy" goes with a message of a conversation, "elsewhere" with one for the user from another conversation, "notice" is from EverTower itself. */
/** How a copy of the user's own message begins on the phone. */
export const OWN_COPY = 'You, in EverTower: '

export interface SignalRow {
  key: string; kind: 'phone' | 'page' | 'copy' | 'elsewhere' | 'notice'; chat: string; at: string; text: string
  state: 'waiting' | 'sending' | 'sent' | 'failed' | 'received' | 'passed' | 'dropped'; reason: string | null
  /** When its parts were sent. A reply on the phone names one of them. */
  stamps: number[]
  /** The item a copy was made of. */
  item: string | null
  /** Its place among all tries to send, when it may be on the phone. */
  tried?: number | null
}

/** A session that is being started for someone. */
export interface Attempt { person: string; name: string; path: string; at: string; /** Sessions with this name that were there already. They are never ended. */ before: string[] }

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, cwd TEXT, agent TEXT);
  CREATE TABLE IF NOT EXISTS session_names (session TEXT, name TEXT, PRIMARY KEY (session, name));
  CREATE TABLE IF NOT EXISTS subagents (session TEXT, name TEXT, PRIMARY KEY (session, name));
  CREATE TABLE IF NOT EXISTS sends (id TEXT PRIMARY KEY, session TEXT, at TEXT, recipient TEXT, text TEXT, summary TEXT, ok INTEGER, msg_id TEXT);
  CREATE TABLE IF NOT EXISTS receipts (key TEXT PRIMARY KEY, session TEXT, at TEXT, msg_id TEXT, from_address TEXT, from_name TEXT, text TEXT);
  CREATE TABLE IF NOT EXISTS recaps (id TEXT PRIMARY KEY, session TEXT, at TEXT, text TEXT);
  CREATE TABLE IF NOT EXISTS notes (id TEXT PRIMARY KEY, repo TEXT, section TEXT, text TEXT, at TEXT, date_only INTEGER, edited INTEGER);
  CREATE TABLE IF NOT EXISTS touches (session TEXT, at TEXT, PRIMARY KEY (session, at));
  CREATE TABLE IF NOT EXISTS closings (id TEXT PRIMARY KEY, session TEXT, at TEXT, text TEXT);
  CREATE TABLE IF NOT EXISTS typed (session TEXT, at TEXT, PRIMARY KEY (session, at));
  CREATE TABLE IF NOT EXISTS briefings (person TEXT, colleague TEXT, at TEXT, asked TEXT, done INTEGER DEFAULT 0, tries INTEGER DEFAULT 0, PRIMARY KEY (person, colleague));
  CREATE TABLE IF NOT EXISTS summaries (person TEXT PRIMARY KEY, at TEXT);
  CREATE TABLE IF NOT EXISTS letters (id TEXT PRIMARY KEY, session TEXT, sender TEXT, receiver TEXT, at TEXT, text TEXT, sent TEXT, state TEXT, tries INTEGER DEFAULT 0);
  CREATE INDEX IF NOT EXISTS letter_states ON letters (state);
  CREATE TABLE IF NOT EXISTS mail_paused (id INTEGER PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS mail_alarm (id INTEGER PRIMARY KEY, reason TEXT);
  CREATE TABLE IF NOT EXISTS caught_up (id INTEGER PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS outgoing (id TEXT PRIMARY KEY, at TEXT, person TEXT, text TEXT, urgent INTEGER, answers TEXT, state TEXT, reason TEXT, msg_id TEXT, audience TEXT, session TEXT, removed_at TEXT, removes TEXT, intro TEXT, chat TEXT, also TEXT, replaces TEXT, editing_at TEXT, phone TEXT, due TEXT);
  CREATE TABLE IF NOT EXISTS introduced (session TEXT PRIMARY KEY, text TEXT, at TEXT);
  CREATE TABLE IF NOT EXISTS hidden (item TEXT PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS asides (item TEXT PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS positions (file TEXT PRIMARY KEY, offset INTEGER, inode INTEGER);
  CREATE TABLE IF NOT EXISTS inboxes (repo TEXT PRIMARY KEY, text TEXT);
  CREATE TABLE IF NOT EXISTS people (id TEXT PRIMARY KEY, name TEXT, photo TEXT, character TEXT);
  CREATE TABLE IF NOT EXISTS added (id TEXT PRIMARY KEY, path TEXT, agent TEXT, tool TEXT, repo TEXT, role TEXT, name TEXT, photo TEXT, removed INTEGER);
  CREATE TABLE IF NOT EXISTS added_sessions (session TEXT PRIMARY KEY, person TEXT, tool TEXT, path TEXT);
  CREATE TABLE IF NOT EXISTS homes (person TEXT PRIMARY KEY, tool TEXT);
  CREATE TABLE IF NOT EXISTS lost (person TEXT PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS successions (person TEXT PRIMARY KEY, successor TEXT, at TEXT, replaced TEXT);
  CREATE TABLE IF NOT EXISTS replacements (id TEXT PRIMARY KEY, successor TEXT, at TEXT, state TEXT);
  CREATE TABLE IF NOT EXISTS replacement_parts (replacement TEXT, person TEXT, part TEXT, asked TEXT, done INTEGER DEFAULT 0, tries INTEGER DEFAULT 0, PRIMARY KEY (replacement, person));
  CREATE TABLE IF NOT EXISTS genders (person TEXT PRIMARY KEY, is_man INTEGER);
  CREATE TABLE IF NOT EXISTS used_photos (photo TEXT PRIMARY KEY, person TEXT);
  CREATE TABLE IF NOT EXISTS assignments (person TEXT PRIMARY KEY, topic TEXT, text TEXT, at TEXT);
  CREATE TABLE IF NOT EXISTS candidates (person TEXT PRIMARY KEY, session TEXT, succeeds TEXT);
  CREATE TABLE IF NOT EXISTS started (session TEXT PRIMARY KEY, agent TEXT);
  CREATE TABLE IF NOT EXISTS attempts (person TEXT PRIMARY KEY, name TEXT, path TEXT, at TEXT, before TEXT);
  CREATE TABLE IF NOT EXISTS retired (session TEXT PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS approved_roles (person TEXT PRIMARY KEY, role TEXT, file TEXT);
  CREATE TABLE IF NOT EXISTS roles (id TEXT PRIMARY KEY, name TEXT, description TEXT);
  CREATE TABLE IF NOT EXISTS offered_roles (id TEXT PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS installation (id INTEGER PRIMARY KEY CHECK (id = 1), seed TEXT);
  CREATE TABLE IF NOT EXISTS signal_settings (id INTEGER PRIMARY KEY CHECK (id = 1), value TEXT);
  CREATE TABLE IF NOT EXISTS signal_messages (key TEXT PRIMARY KEY, kind TEXT, chat TEXT, at TEXT, text TEXT, state TEXT, reason TEXT, stamps TEXT, item TEXT, tried INTEGER);
  CREATE INDEX IF NOT EXISTS signal_states ON signal_messages (state);
  CREATE TABLE IF NOT EXISTS conversations (id TEXT PRIMARY KEY, position INTEGER, name TEXT, members TEXT, updates TEXT, closed TEXT);
  CREATE TABLE IF NOT EXISTS helper_runs (id TEXT PRIMARY KEY, session TEXT, at TEXT, agent TEXT);
  CREATE TABLE IF NOT EXISTS session_steps (id TEXT PRIMARY KEY, session TEXT, at TEXT, steps TEXT);
  CREATE INDEX IF NOT EXISTS step_times ON session_steps (at);
  CREATE TABLE IF NOT EXISTS changes (session TEXT, at TEXT, PRIMARY KEY (session, at));
  CREATE INDEX IF NOT EXISTS closing_times ON closings (session, at);
  CREATE TABLE IF NOT EXISTS connections (id TEXT PRIMARY KEY, name TEXT, projects TEXT, at TEXT);
  CREATE TABLE IF NOT EXISTS agreements (connection TEXT PRIMARY KEY, text TEXT, at TEXT);
  CREATE TABLE IF NOT EXISTS role_versions (id INTEGER PRIMARY KEY, role TEXT, content TEXT, at TEXT);
  CREATE TABLE IF NOT EXISTS imports (file TEXT PRIMARY KEY, hash TEXT, text TEXT, workflow TEXT);
  CREATE TABLE IF NOT EXISTS covers (person TEXT PRIMARY KEY, projects TEXT);
  CREATE TABLE IF NOT EXISTS tasks (id TEXT PRIMARY KEY, repo TEXT, title TEXT, goal TEXT, not_included TEXT, done_when TEXT, status TEXT, position INTEGER, at TEXT, author TEXT, workflow TEXT, started_at TEXT, ended_at TEXT, report TEXT, deleted INTEGER DEFAULT 0);
  CREATE TABLE IF NOT EXISTS guests (candidate TEXT, person TEXT, state TEXT, at TEXT, tries INTEGER, PRIMARY KEY (candidate, person));
  CREATE TABLE IF NOT EXISTS limited (session TEXT PRIMARY KEY, at TEXT);
  CREATE TABLE IF NOT EXISTS passed (item TEXT, person TEXT, PRIMARY KEY (item, person));
  CREATE TABLE IF NOT EXISTS rests (item TEXT PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS results (item TEXT PRIMARY KEY, file TEXT);
  CREATE TABLE IF NOT EXISTS trash (id TEXT PRIMARY KEY, kind TEXT, name TEXT, project TEXT, at TEXT, content TEXT);
  CREATE TABLE IF NOT EXISTS workflows (id TEXT PRIMARY KEY, repo TEXT, name TEXT, is_default INTEGER, steps TEXT, at TEXT);
`

/** The page with everything. The user can't rename it. */
const HOME = 'Home'
function firstConversations({ repos, people }: Config): Conversation[] {
  const ids = (test: (p: Person) => boolean) => people.filter(test).map((p) => p.id)
  return [
    { id: 'everything', name: HOME, members: 'all', updates: 'with' },
    { id: 'liaisons', name: 'Liaisons', members: ids((p) => p.role === 'liaison'), updates: 'none' },
    ...repos.map((r): Conversation => ({ id: `team-${r.name}`, name: `${r.name} team`, members: ids((p) => p.repo === r.name), updates: 'with' })),
    { id: 'updates', name: 'Worker updates', members: ids((p) => p.role === 'worker'), updates: 'only' },
  ]
}

/** How long to wait when another program is using the database. */
const BUSY_TIMEOUT_MS = 500

/** Creates the file first, so that it is never readable by others, not even for a moment. */
function preparePrivateFile(file: string): void {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  closeSync(openSync(file, 'a', 0o600))
  chmodSync(file, 0o600)
}

const SELECT_LETTER = 'SELECT id, session, sender AS "from", receiver AS "to", at, text, sent, state, tries, chat FROM letters'

export type Store = ReturnType<typeof openStore>

type StoredOutgoing = Omit<OutgoingRow, 'urgent' | 'audience' | 'session' | 'removedAt' | 'removes' | 'intro' | 'chat' | 'also' | 'phone' | 'replaces' | 'editingAt' | 'due' | 'carrier' | 'background'>
  & { urgent: number; audience: 'all' | 'affected' | null; session: string | null; removedAt: string | null; removes: string | null; intro: string | null; chat: string | null; also: string | null; phone: string | null; replaces: string | null; editingAt: string | null; due: string | null; carrier: string | null; background: string | null }
const SELECT_OUTGOING = 'SELECT id, at, person AS "to", text, urgent, answers, state, reason, msg_id AS msgId, audience, session, removed_at AS removedAt, removes, intro, chat, also, phone, replaces, editing_at AS editingAt, due, carrier, background FROM outgoing'
const outgoingFrom = ({ urgent, audience, session, removedAt, removes, intro, chat, also, phone, replaces, editingAt, due, carrier, background, ...o }: StoredOutgoing): OutgoingRow =>
  ({ ...o, urgent: urgent === 1, ...(audience && { audience }), ...(session && { session }), ...(removedAt && { removedAt }), ...(removes && { removes }), ...(intro && { intro }), ...(chat && { chat }), ...(also && { also }), ...(phone && { phone: true }), ...(replaces && { replaces }), ...(editingAt && { editingAt }), ...(due && { due }), ...(carrier && { carrier }), ...(background && { background: true }) })

type StoredSignal = Omit<SignalRow, 'stamps'> & { stamps: string }
const signalFrom = (r: StoredSignal): SignalRow => ({ ...r, stamps: JSON.parse(r.stamps) as number[] })

export function openStore(file: string, config: Config) {
  if (file !== ':memory:') preparePrivateFile(file)
  const db = new DatabaseSync(file, { timeout: BUSY_TIMEOUT_MS })
  const isKnown = (table: string) => db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table) !== undefined
  // An older version has skipped the closing replies: read all transcripts again. Facts that are already saved stay as they are.
  const readAgain = isKnown('positions') && !isKnown('closings')
  db.exec(SCHEMA)
  // Columns that older databases don't have yet.
  for (const [table, names] of [['outgoing', ['audience', 'session', 'removed_at', 'removes', 'intro', 'chat', 'also', 'replaces', 'editing_at', 'phone', 'due', 'carrier', 'background']], ['people', ['character']], ['successions', ['replaced']], ['added_sessions', ['tool', 'path']], ['conversations', ['closed']], ['candidates', ['succeeds']], ['tasks', ['request', 'lead', 'file', 'held_by', 'was_draft']], ['workflows', ['lead']], ['letters', ['chat']]] as const) {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name)
    for (const name of names) if (!columns.includes(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} TEXT`)
  }
  if (!db.prepare('PRAGMA table_info(signal_messages)').all().some((c) => c.name === 'tried')) {
    db.exec('ALTER TABLE signal_messages ADD COLUMN tried INTEGER')
    // Until now, messages were nearly always sent in the order in which they were made.
    db.exec("UPDATE signal_messages SET tried = rowid WHERE kind IN ('copy', 'elsewhere') AND state IN ('sent', 'sending', 'failed')")
  }
  if (readAgain) db.exec('DELETE FROM positions')

  const statements = new Map<string, ReturnType<DatabaseSync['prepare']>>()
  const prepare = (sql: string) => {
    const known = statements.get(sql) ?? db.prepare(sql)
    statements.set(sql, known)
    return known
  }
  const run = (sql: string, ...values: (string | number | null)[]) => Number(prepare(sql).run(...values).changes) > 0
  const all = <T>(sql: string, ...values: string[]) => prepare(sql).all(...values) as T[]
  const get = <T>(sql: string, ...values: string[]) => prepare(sql).get(...values) as T | undefined

  const addedWhere = (condition: string, ...values: string[]): AddedRow[] =>
    all<Omit<AddedRow, 'sessions'>>(`SELECT id, path, agent, tool, repo, role, name, photo FROM added WHERE ${condition} ORDER BY rowid`, ...values)
      .map((r) => ({ ...r, sessions: all<{ session: string }>("SELECT session FROM added_sessions WHERE person = ? AND COALESCE(tool, 'pi') = 'pi' ORDER BY rowid", r.id).map((s) => s.session) }))
  const added = () => addedWhere('removed = 0')
  // Before both tools were kept here, every session was one in pi, in the folder of its person.
  const owned = () => all<OwnedSession>("SELECT session, person, COALESCE(tool, 'pi') AS tool, COALESCE(path, (SELECT path FROM added WHERE id = person)) AS path FROM added_sessions ORDER BY rowid").map((s) => ({ ...s }))
  const homes = () => new Map(all<{ person: string; tool: Tool }>('SELECT person, tool FROM homes').map((h) => [h.person, h.tool]))
  const fates = () => ({ lost: new Set(all<{ person: string }>('SELECT person FROM lost').map((l) => l.person)), successions: all<Omit<Succession, 'isReplaced'> & { replaced: string | null }>('SELECT person, successor, at, replaced FROM successions ORDER BY rowid').map(({ replaced, ...s }): Succession => ({ ...s, ...(replaced && { isReplaced: true }) })) })
  /** For good, also when the person gets another one. */
  const usePhoto = (photo: string, person: string) => run('INSERT OR IGNORE INTO used_photos VALUES (?, ?)', photo, person)
  let current: Config | null = null

  const store = {
    // Facts. Each returns true when something was added or changed.
    addSession: (id: string, facts: { cwd?: string; agent?: string; name?: string }) => {
      // The first folder wins: a session keeps its project when it later works elsewhere.
      const session = run(`INSERT INTO sessions VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET cwd = COALESCE(cwd, excluded.cwd), agent = COALESCE(excluded.agent, agent)
        WHERE (cwd IS NULL AND excluded.cwd IS NOT NULL) OR (excluded.agent IS NOT NULL AND agent IS NOT excluded.agent)`, id, facts.cwd ?? null, facts.agent ?? null)
      const name = facts.name ? run('INSERT OR IGNORE INTO session_names VALUES (?, ?)', id, facts.name) : false
      return session || name
    },
    addSubagent: (session: string, name: string) => run('INSERT OR IGNORE INTO subagents VALUES (?, ?)', session, name),
    addSend: (s: Omit<SendRow, 'ok' | 'msgId'>) => run('INSERT OR IGNORE INTO sends VALUES (?, ?, ?, ?, ?, ?, NULL, NULL)', s.toolUseId, s.sessionId, s.at, s.to, s.text, s.summary),
    setSendResult: (id: string, ok: boolean, msgId: string | null) =>
      run('UPDATE sends SET ok = ?, msg_id = ? WHERE id = ? AND ok IS NULL', Number(ok), msgId, id),
    addReceipt: (r: ReceiptRow) => run('INSERT OR IGNORE INTO receipts VALUES (?, ?, ?, ?, ?, ?, ?)', r.key, r.sessionId, r.at, r.msgId, r.fromAddress, r.fromName, r.text),
    addRecap: (r: RecapRow) => run('INSERT OR IGNORE INTO recaps VALUES (?, ?, ?, ?)', r.recordId, r.sessionId, r.at, r.text),
    addNote: (n: NoteRow) => run('INSERT OR IGNORE INTO notes VALUES (?, ?, ?, ?, ?, ?, ?)', n.id, n.repo, n.section, n.text, n.at, Number(n.dateOnly), Number(n.edited)),
    addTouch: (t: TouchRow) => run('INSERT OR IGNORE INTO touches VALUES (?, ?)', t.sessionId, t.at),
    addClosing: (c: ClosingRow) => run('INSERT OR IGNORE INTO closings VALUES (?, ?, ?, ?)', c.recordId, c.sessionId, c.at, c.text),
    addTyped: (t: TouchRow) => run('INSERT OR IGNORE INTO typed VALUES (?, ?)', t.sessionId, t.at),
    facts: (): Facts => {
      const names = Map.groupBy(all<{ session: string; name: string }>('SELECT session, name FROM session_names ORDER BY rowid'), (n) => n.session)
      return {
        sessions: all<Omit<SessionRow, 'names'>>('SELECT id, cwd, agent FROM sessions ORDER BY rowid').map((s) => ({ ...s, names: (names.get(s.id) ?? []).map((n) => n.name) })),
        subagents: new Set(all<{ key: string }>("SELECT session || ' ' || name AS key FROM subagents").map((s) => s.key)),
        sends: all<Omit<SendRow, 'ok'> & { ok: number | null }>('SELECT id AS toolUseId, session AS sessionId, at, recipient AS "to", text, summary, ok, msg_id AS msgId FROM sends ORDER BY at')
          .map((s) => ({ ...s, ok: s.ok === null ? null : s.ok === 1 })),
        receipts: all<ReceiptRow>('SELECT key, session AS sessionId, at, msg_id AS msgId, from_address AS fromAddress, from_name AS fromName, text FROM receipts ORDER BY at'),
        recaps: all<RecapRow>('SELECT id AS recordId, session AS sessionId, at, text FROM recaps ORDER BY at'),
        notes: all<Omit<NoteRow, 'dateOnly' | 'edited'> & { dateOnly: number; edited: number }>('SELECT id, repo, section, text, at, date_only AS dateOnly, edited FROM notes ORDER BY at, rowid')
          .map((n) => ({ ...n, dateOnly: n.dateOnly === 1, edited: n.edited === 1 })),
        touches: all<TouchRow>('SELECT session AS sessionId, at FROM touches'),
        closings: all<ClosingRow>('SELECT id AS recordId, session AS sessionId, at, text FROM closings ORDER BY at'),
        typed: all<TouchRow>('SELECT session AS sessionId, at FROM typed'),
        outgoing: all<StoredOutgoing>(`${SELECT_OUTGOING} ORDER BY at, rowid`).map(outgoingFrom),
        meetingLetters: store.meetingLetters(),
      }
    },

    // Helpers of a worker
    addHelperRun: ({ id, sessionId, at, agent }: { id: string; sessionId: string; at: string; agent: string }) => run('INSERT OR IGNORE INTO helper_runs VALUES (?, ?, ?, ?)', id, sessionId, at, agent),
    /** It couldn't be started. */
    dropHelperRun: (id: string) => run('DELETE FROM helper_runs WHERE id = ?', id),
    addSteps: ({ recordId, sessionId, at, steps }: { recordId: string; sessionId: string; at: string; steps: TaskStep[] }) => run('INSERT OR IGNORE INTO session_steps VALUES (?, ?, ?, ?)', recordId, sessionId, at, JSON.stringify(steps)),
    /** The lists of steps written in this time, oldest first. */
    stepsBetween: (from: string, to: string | null) => all<{ session: string; at: string; steps: string }>('SELECT session, at, steps FROM session_steps WHERE at >= ? AND at <= ? ORDER BY at, rowid', from, to ?? '9999').map((r) => ({ ...r, steps: JSON.parse(r.steps) as TaskStep[] })),
    addChange: ({ sessionId, at }: { sessionId: string; at: string }) => run('INSERT OR IGNORE INTO changes VALUES (?, ?)', sessionId, at),
    /** Oldest first. */
    helperRuns: (agent: string) => all<{ session: string; at: string; cwd: string | null }>('SELECT r.session, r.at, s.cwd FROM helper_runs r LEFT JOIN sessions s ON s.id = r.session WHERE r.agent = ? ORDER BY r.at', agent),
    /** The answer that ends the turn of this moment. Null while it is still going on. */
    nextClosing: (session: string, at: string): string | null => get<{ at: string | null }>('SELECT MIN(at) AS at FROM closings WHERE session = ? AND at >= ?', session, at)?.at ?? null,
    /** The ends of all turns in which an agent has changed files, or had a helper do something. */
    taskEnds: () => all<{ session: string; at: string; cwd: string | null }>(`SELECT DISTINCT e.session, e.at, s.cwd FROM (SELECT c.session, (SELECT MIN(p.at) FROM closings p WHERE p.session = c.session AND p.at >= c.at) AS at FROM (SELECT session, at FROM changes UNION SELECT session, at FROM helper_runs) c) e
      LEFT JOIN sessions s ON s.id = e.session WHERE e.at IS NOT NULL`),
    /** `at` is when it was created. */
    workflows: (): (Workflow & { at: string })[] => all<{ id: string; repo: string; name: string; isDefault: number; steps: string; at: string; lead: string | null }>('SELECT id, repo, name, is_default AS isDefault, steps, at, lead FROM workflows ORDER BY rowid')
      .map(({ lead, ...w }) => ({ ...w, ...(lead && { lead: true }), isDefault: w.isDefault === 1, steps: JSON.parse(w.steps) as Step[] })),
    /** Each who leads workflows in a project has exactly one default. */
    saveWorkflow({ id, repo, name, isDefault, steps, lead }: Workflow, at: string): void {
      store.transaction(() => {
        run('INSERT INTO workflows (id, repo, name, is_default, steps, at, lead) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name, is_default = excluded.is_default, steps = excluded.steps, lead = excluded.lead', id, repo, name, Number(isDefault), JSON.stringify(steps), at, lead ? 'yes' : null)
        if (isDefault) run('UPDATE workflows SET is_default = 0 WHERE repo = ? AND id != ? AND lead IS ?', repo, id, lead ? 'yes' : null)
        store.ensureDefault(repo)
      })
    },
    deleteWorkflow({ id, repo }: Pick<Workflow, 'id' | 'repo'>): void {
      store.transaction(() => {
        run('DELETE FROM workflows WHERE id = ?', id)
        store.ensureDefault(repo)
      })
    },
    /** Newest first. */
    roleVersions: (role: string): (RoleContent & { id: number; at: string })[] => all<{ id: number; content: string; at: string }>('SELECT id, content, at FROM role_versions WHERE role = ? ORDER BY id DESC LIMIT 20', role).map(({ id, content, at }) => ({ ...(JSON.parse(content) as RoleContent), id, at })),
    addRoleVersion: (role: string, content: RoleContent, at: string) => run('INSERT INTO role_versions (role, content, at) VALUES (?, ?, ?)', role, JSON.stringify(content), at),
    importOf: (file: string): { hash: string; text: string; workflow: string } | null => get<{ hash: string; text: string; workflow: string }>('SELECT hash, text, workflow FROM imports WHERE file = ?', file) ?? null,
    saveImport: ({ file, hash, text, workflow }: { file: string; hash: string; text: string; workflow: string }) => run('INSERT OR REPLACE INTO imports VALUES (?, ?, ?, ?)', file, hash, text, workflow),
    groups: (): Group[] => all<Omit<Group, 'projects'> & { projects: string }>('SELECT id, name, projects, at FROM connections ORDER BY name').map((g) => ({ ...g, projects: JSON.parse(g.projects) as string[] })),
    saveGroup: ({ id, name, projects, at }: Group) => run('INSERT OR REPLACE INTO connections VALUES (?, ?, ?, ?)', id, name, JSON.stringify(projects), at),
    deleteGroup: (id: string) => run('DELETE FROM connections WHERE id = ?', id),
    agreementOf: (id: string): { text: string; at: string } | null => { const row = get<{ text: string; at: string }>('SELECT text, at FROM agreements WHERE connection = ?', id); return row ? { ...row } : null },
    setAgreement: (id: string, { text, at }: { text: string; at: string }) => run('INSERT OR REPLACE INTO agreements VALUES (?, ?, ?)', id, text, at),
    tasks: (): Task[] => all<Omit<Task, 'request' | 'lead' | 'file' | 'heldBy' | 'wasDraft'> & { request: string | null; lead: string | null; file: string | null; heldBy: string | null; wasDraft: string | null }>(`SELECT id, repo, title, goal, not_included AS notIncluded, done_when AS doneWhen, status, position, at, author, workflow, started_at AS startedAt, ended_at AS endedAt, report, request, lead, file, held_by AS heldBy, was_draft AS wasDraft FROM tasks WHERE deleted = 0 ORDER BY position, at, id`).map(({ request, lead, file, heldBy, wasDraft, ...t }) => ({ ...t, ...(heldBy && { heldBy }), ...(wasDraft && { wasDraft: true }), ...(lead && { lead: true }), ...(file && { file }), ...(request && { request: JSON.parse(request) as TaskRequest }) })),
    /** False when it was there before, also when the user has deleted it since. */
    addTask: (t: Task): boolean => run('INSERT OR IGNORE INTO tasks (id, repo, title, goal, not_included, done_when, status, position, at, author, workflow, request, lead) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', t.id, t.repo, t.title, t.goal, t.notIncluded, t.doneWhen, t.status, t.position, t.at, t.author, t.workflow, t.request ? JSON.stringify(t.request) : null, t.lead ? 'yes' : null),
    /** Only from the state it was seen in, so that two changes at once can't both count. */
    updateTask: (t: Task, from: TaskStatus): boolean => run('UPDATE tasks SET repo = ?, title = ?, goal = ?, not_included = ?, done_when = ?, status = ?, position = ?, workflow = ?, started_at = ?, ended_at = ?, report = ?, request = ?, lead = ?, file = ?, held_by = ?, was_draft = ? WHERE id = ? AND status = ? AND deleted = 0', t.repo, t.title, t.goal, t.notIncluded, t.doneWhen, t.status, t.position, t.workflow, t.startedAt, t.endedAt, t.report, t.request ? JSON.stringify(t.request) : null, t.lead ? 'yes' : null, t.file ?? null, t.status === 'onHold' ? t.heldBy ?? null : null, t.status === 'onHold' && t.wasDraft ? 'yes' : null, t.id, from),
    /** The last thing a session read before a time: what was typed there, or the id of a message. */
    lastHeard: (session: string, at: string) => get<{ isTyped: number; id: string | null }>(`SELECT * FROM (
      SELECT 1 AS isTyped, NULL AS id, at FROM typed WHERE session = ?1 UNION ALL
      SELECT 0, COALESCE((SELECT id FROM outgoing WHERE msg_id = receipts.msg_id), msg_id), at FROM receipts WHERE session = ?1
    ) WHERE at < ?2 ORDER BY at DESC, isTyped LIMIT 1`, session, at),
    /** True only the first time, so that an old message never puts something on hold again. */
    readRest: (item: string): boolean => run('INSERT OR IGNORE INTO rests VALUES (?)', item),
    setReportFile: (id: string, file: string) => run('UPDATE tasks SET file = ? WHERE id = ?', file, id),
    deleteTask: (id: string) => run("UPDATE tasks SET deleted = 1 WHERE id = ? AND status IN ('draft', 'onHold', 'waiting', 'done')", id),
    /** What was in the queue comes back as a draft: nothing starts because it was restored. */
    undeleteTask: (id: string) => run("UPDATE tasks SET deleted = 0, status = CASE status WHEN 'waiting' THEN 'draft' ELSE status END WHERE id = ? AND deleted = 1", id),
    /** For good. Only its id stays, so that the same draft never comes back. */
    forgetTask: (id: string): void => { run("UPDATE tasks SET title = '', goal = '', not_included = '', done_when = '', report = NULL, request = NULL WHERE id = ? AND deleted = 1", id) },
    /** The files of results for the team, by the reply they come from. */
    results: () => new Map(all<{ item: string; file: string }>('SELECT item, file FROM results').map((r) => [r.item, r.file])),
    addResult: (item: string, file: string) => run('INSERT OR IGNORE INTO results VALUES (?, ?)', item, file),
    /** Newest first. */
    trash: (): (TrashEntry & { content: unknown })[] => all<Omit<TrashEntry, 'project'> & { project: string | null; content: string }>('SELECT id, kind, name, project, at, content FROM trash ORDER BY at DESC, rowid DESC')
      .map(({ project, content, ...e }) => ({ ...e, ...(project && { project }), content: JSON.parse(content) as unknown })),
    addTrash: (e: TrashEntry & { content: unknown }) => run('INSERT INTO trash (id, kind, name, project, at, content) VALUES (?, ?, ?, ?, ?, ?)', e.id, e.kind, e.name, e.project ?? null, e.at, JSON.stringify(e.content)),
    dropTrash: (id: string) => run('DELETE FROM trash WHERE id = ?', id),
    ensureDefault(repo: string): void {
      for (const lead of ['yes', null]) run('UPDATE workflows SET is_default = 1 WHERE rowid = (SELECT MIN(rowid) FROM workflows WHERE repo = ?1 AND lead IS ?2) AND NOT EXISTS (SELECT 1 FROM workflows WHERE repo = ?1 AND lead IS ?2 AND is_default = 1)', repo, lead)
    },

    // The user's own messages
    /** False when a message with this id exists already. */
    addOutgoing: (o: OutgoingRow) => run(`INSERT OR IGNORE INTO outgoing (id, at, person, text, urgent, answers, state, reason, msg_id, audience, session, removes, intro, chat, also, phone, replaces, due, background)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, o.id, o.at, o.to, o.text, Number(o.urgent), o.answers, o.state, o.reason, o.msgId, o.audience ?? null, o.session ?? null, o.removes ?? null, o.intro ?? null, o.chat ?? null, o.also ?? null, o.phone ? '1' : null, o.replaces ?? null, o.due ?? null, o.background ? '1' : null),
    /** One message, or all copies of a message to several people, unless it is removed. */
    outgoingOf: (id: string): OutgoingRow[] => all<StoredOutgoing>(`${SELECT_OUTGOING} WHERE (id = ? OR id LIKE ? ESCAPE '!') AND removed_at IS NULL ORDER BY rowid`, id, `${id.replace(/[!%_]/g, '!$&')}:%`).map(outgoingFrom),
    removeOutgoing: (id: string, at: string) => run('UPDATE outgoing SET removed_at = ? WHERE id = ? AND removed_at IS NULL', at, id),
    /** With null, the message is no longer being edited. */
    setEditing: (id: string, at: string | null) => run('UPDATE outgoing SET editing_at = ? WHERE id = ?', at, id),
    /** Whether its agent has got another message since. Notes about messages don't count. */
    hasLaterOutgoing: ({ id, to }: Pick<OutgoingRow, 'id' | 'to'>): boolean =>
      get('SELECT 1 FROM outgoing WHERE person = ? AND removed_at IS NULL AND removes IS NULL AND rowid > (SELECT rowid FROM outgoing WHERE id = ?)', to, id) !== undefined,
    /** Notes to its agent about this message, oldest first. */
    notesAbout: (id: string): OutgoingRow[] => all<StoredOutgoing>(`${SELECT_OUTGOING} WHERE removes = ? ORDER BY rowid`, id).map(outgoingFrom),
    /** The session that has read a message. */
    readerOf: ({ id, msgId }: Pick<OutgoingRow, 'id' | 'msgId'>): string | undefined => (get('SELECT session FROM receipts WHERE msg_id IN (?, ?)', msgId ?? id, id) as { session: string } | undefined)?.session,
    hasOutgoing: (id: string) => get('SELECT 1 FROM outgoing WHERE id = ?', id) !== undefined,
    /** Messages to a person that may have been sent, but aren't in a session file yet. */
    unreadOutgoing: (person: string): OutgoingRow[] => all<StoredOutgoing>(`${SELECT_OUTGOING}
      WHERE person = ? AND state NOT IN ('failed', 'waiting') AND carrier IS NULL AND id NOT IN (SELECT msg_id FROM receipts WHERE msg_id IS NOT NULL) ORDER BY at, rowid`, person).map(outgoingFrom),
    setOutgoing: (id: string, o: Pick<OutgoingRow, 'state' | 'reason' | 'msgId'>) => run('UPDATE outgoing SET state = ?, reason = ?, msg_id = ? WHERE id = ?', o.state, o.reason, o.msgId, id),
    /** A session may have another name once it is awake. */
    setOutgoingSession: (id: string, session: string) => run('UPDATE outgoing SET session = ? WHERE id = ?', session, id),
    /** For the start: whatever was being sent when EverTower stopped has an unknown end. */
    forgetSending: () => run("UPDATE outgoing SET state = 'unknown', reason = 'EverTower was stopped while sending. The message may or may not have been sent.' WHERE state = 'sending' OR (state = 'waiting' AND carrier IS NOT NULL)"),

    /** What nobody has begun to bring to its agent yet, oldest first. Not while the user is changing it. */
    waitingOutgoing: (): OutgoingRow[] => all<StoredOutgoing>(`${SELECT_OUTGOING} WHERE state = 'waiting' AND carrier IS NULL AND removed_at IS NULL AND editing_at IS NULL ORDER BY at, rowid`).map(outgoingFrom),
    setCarrier: (id: string, carrier: string | null) => run("UPDATE outgoing SET carrier = ? WHERE id = ? AND state = 'waiting'", carrier, id),
    /** Only for a message that brought others and didn't arrive: they wait again. */
    dropCarrier(id: string): void {
      store.transaction(() => {
        run("UPDATE outgoing SET carrier = NULL WHERE carrier = ? AND state = 'waiting'", id)
        run("DELETE FROM outgoing WHERE id = ? AND state = 'failed'", id)
      })
    },
    /** True only the first time. */
    beginCatchingUp: (): boolean => run('INSERT OR IGNORE INTO caught_up VALUES (1)'),

    // Messages between agents that EverTower passes on. Each is also a sent message, so that it is shown like any other.
    addLetter({ id, session, from, to, at, text }: Pick<LetterRow, 'id' | 'session' | 'from' | 'to' | 'at' | 'text'>): void {
      store.transaction(() => {
        run("INSERT INTO letters (id, session, sender, receiver, at, text, state) VALUES (?, ?, ?, ?, ?, ?, 'waiting')", id, session, from, to, at, text)
        run('INSERT INTO sends VALUES (?, ?, ?, ?, ?, NULL, NULL, ?)', id, session, at, to, text, id)
      })
    },
    /** Said in the conversation with a candidate, and shown there already. So it is no message of its own. */
    addMeetingLetter: ({ id, from, to, at, text, chat }: Pick<LetterRow, 'id' | 'from' | 'to' | 'at' | 'text'> & { chat: string }): void => {
      run("INSERT INTO letters (id, session, sender, receiver, at, text, state, chat) VALUES (?, '', ?, ?, ?, ?, 'waiting', ?)", id, from, to, at, text, chat)
    },
    meetingLetters: (): LetterRow[] => all<LetterRow>(`${SELECT_LETTER} WHERE chat IS NOT NULL ORDER BY rowid`),
    guests: (candidate: string): GuestRow[] => all<GuestRow>('SELECT person, state, at, tries FROM guests WHERE candidate = ? ORDER BY rowid', candidate),
    setGuests(candidate: string, people: string[]): void {
      for (const { person } of store.guests(candidate)) if (!people.includes(person)) run('DELETE FROM guests WHERE candidate = ? AND person = ?', candidate, person)
      for (const person of people) run("INSERT OR IGNORE INTO guests VALUES (?, ?, 'new', '', 0)", candidate, person)
    },
    setGuest: (candidate: string, person: string, state: GuestRow['state'], at: string, tries: number): void => { run('UPDATE guests SET state = ?, at = ?, tries = ? WHERE candidate = ? AND person = ?', state, at, tries, candidate, person) },
    /** What someone has got of a conversation with a candidate, besides what was written to them. */
    passedTo: (person: string): Set<string> => new Set(all<{ item: string }>('SELECT item FROM passed WHERE person = ?', person).map((r) => r.item)),
    /** When a session in pi last got words of another agent, and so can only read and answer until the user writes. */
    limitedAt: (session: string): string | null => all<{ at: string }>('SELECT at FROM limited WHERE session = ?', session)[0]?.at ?? null,
    setLimited: (session: string, at: string | null): void => { if (at === null) run('DELETE FROM limited WHERE session = ?', session); else run('INSERT INTO limited VALUES (?, ?) ON CONFLICT (session) DO UPDATE SET at = excluded.at', session, at) },
    setPassed: (items: string[], person: string): void => items.forEach((item) => { run('INSERT OR IGNORE INTO passed VALUES (?, ?)', item, person) }),
    letter: (id: string): LetterRow | undefined => get<LetterRow>(`${SELECT_LETTER} WHERE id = ?`, id),
    waitingLetters: (): LetterRow[] => all<LetterRow>(`${SELECT_LETTER} WHERE state = 'waiting' ORDER BY rowid`),
    /** What may have arrived, but isn't in a session file yet. */
    unreadLetters: (): LetterRow[] => all<LetterRow>(`${SELECT_LETTER} WHERE state IN ('sending', 'sent', 'unknown') AND id NOT IN (SELECT msg_id FROM receipts WHERE msg_id IS NOT NULL) ORDER BY rowid`),
    beginLetter: (id: string, sent: string) => run("UPDATE letters SET state = 'sending', sent = ?, tries = tries + 1 WHERE id = ?", sent, id),
    setLetter(id: string, state: LetterRow['state']): void {
      run('UPDATE letters SET state = ? WHERE id = ?', state, id)
      if (state === 'failed') run('UPDATE sends SET ok = 0 WHERE id = ?', id)
    },
    /** One that failed gets a new chance. */
    retryLetter(id: string): void {
      if (run("UPDATE letters SET state = 'waiting', tries = 0 WHERE id = ? AND state = 'failed'", id)) run('UPDATE sends SET ok = NULL WHERE id = ?', id)
    },
    /** For the start: nobody knows whether these have arrived. */
    forgetPosting: () => run("UPDATE letters SET state = 'unknown' WHERE state = 'sending'"),
    /** In both directions. */
    lettersBetween: (a: string, b: string, since: string): number => get<{ n: number }>('SELECT COUNT(*) AS n FROM letters WHERE at >= ?1 AND ((sender = ?2 AND receiver = ?3) OR (sender = ?3 AND receiver = ?2))', since, a, b)!.n,
    busyPairs: (since: string, most: number): { a: string; b: string }[] => all<{ a: string; b: string; n: number }>('SELECT MIN(sender, receiver) AS a, MAX(sender, receiver) AS b, COUNT(*) AS n FROM letters WHERE at >= ? GROUP BY 1, 2', since).filter((p) => p.n >= most).map(({ a, b }) => ({ a, b })),
    isMailPaused: (): boolean => get('SELECT 1 FROM mail_paused') !== undefined,
    /** Who tells a new coordinator how things stand. */
    replacements: (): ReplacementRow[] => all<Omit<ReplacementRow, 'parts'>>("SELECT id, successor, at, state FROM replacements WHERE state IN ('handover', 'news') ORDER BY rowid").map((r) => ({
      ...r, parts: all<Omit<ReplacementPart, 'done'> & { done: number }>('SELECT person, part, asked, done, tries FROM replacement_parts WHERE replacement = ? ORDER BY rowid', r.id).map((p) => ({ ...p, done: p.done === 1 })),
    })),
    addReplacement: ({ id, successor, at }: Pick<ReplacementRow, 'id' | 'successor' | 'at'>, parts: Pick<ReplacementPart, 'person' | 'part'>[]): void => store.transaction(() => {
      run("INSERT INTO replacements VALUES (?, ?, ?, 'handover')", id, successor, at)
      parts.forEach((p) => run('INSERT INTO replacement_parts (replacement, person, part) VALUES (?, ?, ?)', id, p.person, p.part))
    }),
    setReplacement: (id: string, state: ReplacementRow['state']): void => { run('UPDATE replacements SET state = ? WHERE id = ?', state, id) },
    /** Null when it didn't arrive after all. */
    setReplacementAsked: (id: string, person: string, asked: string | null): void => { run('UPDATE replacement_parts SET asked = ?, tries = tries + ? WHERE replacement = ? AND person = ?', asked, Number(asked !== null), id, person) },
    setReplacementDone: (id: string, person: string): void => { run('UPDATE replacement_parts SET done = 1 WHERE replacement = ? AND person = ?', id, person) },
    briefings: (): BriefingRow[] => all<Omit<BriefingRow, 'done'> & { done: number }>('SELECT person, colleague, at, asked, done, tries FROM briefings ORDER BY rowid').map((b) => ({ ...b, done: b.done === 1 })),
    addBriefing: (person: string, colleague: string, at: string): void => { run('INSERT OR IGNORE INTO briefings (person, colleague, at) VALUES (?, ?, ?)', person, colleague, at) },
    setAsked: (person: string, colleague: string, asked: string): void => { run('UPDATE briefings SET asked = ?, tries = tries + 1 WHERE person = ? AND colleague = ?', asked, person, colleague) },
    /** It certainly didn't arrive. */
    setNotAsked: (person: string, colleague: string): void => { run('UPDATE briefings SET asked = NULL WHERE person = ? AND colleague = ?', person, colleague) },
    setBriefed: (person: string, colleague: string): void => { run('UPDATE briefings SET done = 1 WHERE person = ? AND colleague = ?', person, colleague) },
    /** The coordinator was asked for its summary. */
    setSummary: (person: string, at: string | null): void => { if (at === null) run('DELETE FROM summaries WHERE person = ?', person); else run('INSERT OR REPLACE INTO summaries VALUES (?, ?)', person, at) },
    hasSummary: (person: string): boolean => get('SELECT person FROM summaries WHERE person = ?', person) !== undefined,
    /** Going on also ends the warning. */
    setMailPaused(paused: boolean): void {
      if (paused) run('INSERT OR IGNORE INTO mail_paused VALUES (1)')
      else for (const table of ['mail_paused', 'mail_alarm']) run(`DELETE FROM ${table}`)
    },
    mailAlarm: (): string | undefined => get<{ reason: string }>('SELECT reason FROM mail_alarm')?.reason,
    setMailAlarm: (reason: string): void => { run('INSERT OR REPLACE INTO mail_alarm VALUES (1, ?)', reason) },

    /** What a session was told about itself and the team, and when. */
    introduction: (session: string) => get<{ text: string; at: string }>('SELECT text, at FROM introduced WHERE session = ?', session),
    setIntroduction: (session: string, text: string, at: string): void => { run('INSERT OR REPLACE INTO introduced VALUES (?, ?, ?)', session, text, at) },

    /** Messages from agents that the user doesn't want to see any more. */
    hidden: () => new Set(all<{ item: string }>('SELECT item FROM hidden').map((h) => h.item)),
    hideItem: (id: string) => run('INSERT OR IGNORE INTO hidden VALUES (?)', id),

    /** Messages the user has put aside without an answer. */
    asides: () => new Set(all<{ item: string }>('SELECT item FROM asides').map((a) => a.item)),
    setAside: (item: string, aside: boolean) => (aside ? run('INSERT OR IGNORE INTO asides VALUES (?)', item) : run('DELETE FROM asides WHERE item = ?', item)),

    // Reading progress
    position: (path: string): Position | null => {
      const p = get<Position>('SELECT offset, inode FROM positions WHERE file = ?', path)
      return p ? { ...p } : null
    },
    setPosition: (path: string, p: Position): void => { run('INSERT OR REPLACE INTO positions VALUES (?, ?, ?)', path, p.offset, p.inode) },
    inboxText: (repo: string): string | null => get<{ text: string }>('SELECT text FROM inboxes WHERE repo = ?', repo)?.text ?? null,
    setInboxText: (repo: string, text: string): void => { run('INSERT OR REPLACE INTO inboxes VALUES (?, ?)', repo, text) },

    // The user's own settings
    /** The settings file with everyone the user has added. */
    config: (): Config => (current ??= withAdded(config, added(), owned(), homes(), { ...fates(), candidates: new Map(all<{ person: string; succeeds: string | null }>('SELECT person, succeeds FROM candidates').map((c) => [c.person, c.succeeds])) })),
    /** Finds someone who was removed. Nobody else gives up their place for a new agent. */
    findAdded: ({ path, agent, tool, sessionId }: Found): AddedRow | undefined => {
      const row = addedWhere('id = (SELECT person FROM added_sessions WHERE session = ?)', sessionId)[0]
        ?? addedWhere('removed = 1 AND path = ? AND tool = ?', path, tool).find((r) => (tool === 'claude' ? r.agent === agent : tool === 'pi' && (r.sessions.length === 0 || r.sessions.includes(sessionId))))
      const changed = row && get<{ name: string | null; photo: string | null }>('SELECT name, photo FROM people WHERE id = ?', row.id)
      return row && { ...row, name: changed?.name ?? row.name, photo: changed?.photo ?? row.photo }
    },
    /** Someone's history is gone, or back again. */
    setLost: (person: string, isLost: boolean): void => {
      run(isLost ? 'INSERT OR IGNORE INTO lost VALUES (?)' : 'DELETE FROM lost WHERE person = ?', person)
      current = null
    },
    setSuccessor: ({ person, successor, at, isReplaced }: Succession): void => {
      run('INSERT INTO successions (person, successor, at, replaced) VALUES (?, ?, ?, ?)', person, successor, at, isReplaced ? 'yes' : null)
      current = null
    },
    /** As the user or a photo said. */
    isMan: (person: string): boolean | null => {
      const row = get<{ isMan: number }>('SELECT is_man AS isMan FROM genders WHERE person = ?', person)
      return row ? row.isMan === 1 : null
    },
    setGender: (person: string, isMan: boolean): void => { run('INSERT OR REPLACE INTO genders VALUES (?, ?)', person, Number(isMan)) },
    /** When a session is first known to have done something. */
    startOf: (session: string): string | null => get<{ at: string | null }>(`SELECT MIN(at) AS at FROM (SELECT at FROM closings WHERE session = ?1 UNION ALL SELECT at FROM typed WHERE session = ?1
      UNION ALL SELECT at FROM receipts WHERE session = ?1 UNION ALL SELECT at FROM sends WHERE session = ?1 UNION ALL SELECT at FROM touches WHERE session = ?1)`, session)?.at ?? null,
    /** Names of people who were removed and may come back. */
    removedNames: (): { id: string; name: string }[] => all<{ id: string; name: string }>('SELECT a.id, COALESCE(p.name, a.name) AS name FROM added a LEFT JOIN people p ON p.id = a.id WHERE a.removed = 1'),
    /** Random, and kept, so that every installation suggests its own names and photos. */
    seed: (): string => {
      run('INSERT OR IGNORE INTO installation VALUES (1, ?)', randomUUID())
      return get<{ seed: string }>('SELECT seed FROM installation')!.seed
    },
    usedPhotos: (): string[] => all<{ photo: string }>('SELECT photo FROM used_photos ORDER BY rowid').map((p) => p.photo),
    /** Who has or had this photo. */
    photoOwner: (photo: string): string | null => get<{ person: string }>('SELECT person FROM used_photos WHERE photo = ?', photo)?.person ?? null,
    /** From now on someone in Claude Code is started with this agent. */
    setAgentOf: (person: string, agent: string | null): void => {
      run('UPDATE added SET agent = ? WHERE id = ?', agent, person)
      current = null
    },
    /** From now on this session is theirs, and nobody else's. */
    giveSession: ({ session, person, tool, path }: OwnedSession): void => {
      run('INSERT OR REPLACE INTO added_sessions (session, person, tool, path) VALUES (?, ?, ?, ?)', session, person, tool, path)
      current = null
    },
    /** The tool someone works in from now on. */
    setHome: (person: string, tool: Tool): void => {
      run('INSERT OR REPLACE INTO homes VALUES (?, ?)', person, tool)
      current = null
    },
    saveAdded: (r: AddedRow): void => {
      run(`INSERT INTO added VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
        ON CONFLICT (id) DO UPDATE SET role = excluded.role, name = excluded.name, photo = excluded.photo, removed = 0`, r.id, r.path, r.agent, r.tool, r.repo, r.role, r.name, r.photo)
      run('DELETE FROM people WHERE id = ?', r.id)
      usePhoto(r.photo, r.id)
      r.sessions.forEach((session) => store.giveSession({ session, person: r.id, tool: r.tool, path: r.path }))
      current = null
    },
    /** Everyone's sessions in this tool. */
    sessionsIn: (tool: Tool): OwnedSession[] => owned().filter((s) => s.tool === tool && store.config().owners?.[s.session] === s.person),
    roles: (): Role[] => all<Role>('SELECT id, name, description FROM roles ORDER BY rowid').map((r) => ({ ...r })),
    /** A new name also changes the people with this role. */
    saveRole: (role: Role): void => {
      const before = store.roles().find((r) => r.id === role.id)
      run('INSERT INTO roles VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name, description = excluded.description', role.id, role.name, role.description)
      if (before) run('UPDATE added SET role = ? WHERE role = ?', role.name, before.name)
      if (before && before.name !== role.name) for (const w of store.workflows()) run('UPDATE workflows SET steps = ? WHERE id = ?', JSON.stringify(w.steps.map((s) => (isSameRole(s.role, before.name) ? { ...s, role: role.name } : s))), w.id)
      current = null
    },
    /** A deleted one doesn't come back by itself, although its file stays. */
    deleteRole: ({ id, name }: Role): void => {
      run('DELETE FROM roles WHERE id = ?', id)
      run('INSERT OR IGNORE INTO offered_roles VALUES (?)', `own:${agentNameOf(name)}`)
    },
    offerOwnRole(role: Role): void {
      if (get('SELECT id FROM offered_roles WHERE id = ?', role.id)) return
      run('INSERT INTO offered_roles VALUES (?)', role.id)
      store.saveRole(role)
    },
    /** Only for people the user has added. */
    setRoleOf: (person: string, role: string): boolean => {
      const isChanged = run('UPDATE added SET role = ? WHERE id = ? AND removed = 0', role, person)
      current = null
      return isChanged
    },
    /** The version of a role that the user approved for someone. */
    approvedRole: (person: string): { role: string; file: AgentFile } | null => {
      const row = get<{ role: string; file: string }>('SELECT role, file FROM approved_roles WHERE person = ?', person)
      return row ? { role: row.role, file: JSON.parse(row.file) as AgentFile } : null
    },
    approveRole: (person: string, role: string, file: AgentFile): void => { run('INSERT OR REPLACE INTO approved_roles VALUES (?, ?, ?)', person, role, JSON.stringify(file)) },
    /** False for people of the settings file. */
    removeAdded: (id: string): boolean => {
      const isRemoved = run('UPDATE added SET removed = 1 WHERE id = ? AND removed = 0', id)
      current = null
      return isRemoved
    },
    /** Someone in this session is still a candidate. */
    setCandidate: (person: string, session: string, succeeds: string | null): void => {
      run('INSERT INTO candidates (person, session, succeeds) VALUES (?, ?, ?)', person, session, succeeds)
      current = null
    },
    sessionOfCandidate: (person: string): string | null => get<{ session: string }>('SELECT session FROM candidates WHERE person = ?', person)?.session ?? null,
    isOfCandidate: (session: string): boolean => get('SELECT 1 FROM candidates WHERE session = ?', session) !== undefined,
    endCandidacy: (person: string): void => {
      run('DELETE FROM candidates WHERE person = ?', person)
      current = null
    },
    /** They never were a colleague, so their name and photo are free again. Their session stays nobody's. */
    forgetCandidate: (person: string): void => {
      if (!run('DELETE FROM candidates WHERE person = ?', person)) return
      for (const sql of ['DELETE FROM added WHERE id = ?', 'DELETE FROM people WHERE id = ?', 'DELETE FROM used_photos WHERE person = ?', 'DELETE FROM assignments WHERE person = ?', 'DELETE FROM covers WHERE person = ?', 'DELETE FROM outgoing WHERE person = ?']) run(sql, person)
      current = null
    },
    /** EverTower has started this session itself, with this agent. Its transcript only begins with the first message. */
    setStarted: (session: string, agent: string | null): void => { run('INSERT OR REPLACE INTO started VALUES (?, ?)', session, agent) },
    startedWith: (session: string): string | null | undefined => get<{ agent: string | null }>('SELECT agent FROM started WHERE session = ?', session)?.agent,
    /** Written down before a session is started, until it is saved whose it is. Whatever is left of it has to be ended. */
    setAttempt: ({ person, name, path, at, before }: Attempt): void => { run('INSERT OR REPLACE INTO attempts VALUES (?, ?, ?, ?, ?)', person, name, path, at, JSON.stringify(before)) },
    attempts: (): Attempt[] => all<Omit<Attempt, 'before'> & { before: string }>('SELECT person, name, path, at, before FROM attempts').map((a) => ({ ...a, before: JSON.parse(a.before) as string[] })),
    endAttempt: (person: string): void => { run('DELETE FROM attempts WHERE person = ?', person) },
    /** A copy has replaced this session, so it is never continued. */
    retire: (session: string): void => { run('INSERT OR IGNORE INTO retired VALUES (?)', session) },
    retired: (): Set<string> => new Set(all<{ session: string }>('SELECT session FROM retired').map((r) => r.session)),
    /** An empty one stays, so that the agent is told that the earlier one is over. */
    covers: (person: string): string[] => JSON.parse(get<{ projects: string }>('SELECT projects FROM covers WHERE person = ?', person)?.projects ?? '[]') as string[],
    setCovers: (person: string, projects: string[]): void => { run('INSERT OR REPLACE INTO covers VALUES (?, ?)', person, JSON.stringify(projects)) },
    setAssignment: (person: string, { topic, text }: Assignment): void => { run('INSERT OR REPLACE INTO assignments VALUES (?, ?, ?, ?)', person, topic, text, new Date().toISOString()) },
    /** Also of someone who was removed. */
    assignmentOf: (person: string): Assignment | undefined => {
      const row = get<Assignment>('SELECT topic, text FROM assignments WHERE person = ?', person)
      return row && { ...row }
    },
    /** Whether a session has a message from the user, or may get one that is on its way to this person. */
    hasMessage: (session: string, person: string, names: string[]): boolean =>
      get("SELECT 1 FROM receipts WHERE session = ? AND from_name = 'EverTower'", session) !== undefined || store.unreadOutgoing(person).some((o) => o.session === undefined || names.includes(o.session)),
    people: (): Person[] => {
      const assignments = new Map(all<Assignment & { person: string; at: string }>('SELECT person, topic, text, at FROM assignments').map(({ person, ...a }) => [person, a]))
      const covers = new Map(all<{ person: string; projects: string }>('SELECT person, projects FROM covers').map((c) => [c.person, JSON.parse(c.projects) as string[]]))
      const changes = new Map(all<{ id: string; name: string | null; photo: string | null; character: string | null }>('SELECT * FROM people').map((p) => [p.id, p]))
      // Someone who was removed since is no longer in the list, but still has a name.
      const nameOf = (id: string, known: string) => changes.get(id)?.name ?? (known || get<{ name: string }>('SELECT name FROM added WHERE id = ?', id)?.name || 'someone')
      return store.config().people.map((p) => ({ ...p, ...(covers.has(p.id) && { covers: covers.get(p.id)! }), ...(assignments.has(p.id) && { assignment: assignments.get(p.id)! }), ...(p.former && { former: { ...p.former, name: nameOf(p.former.by, p.former.name) } }), ...(p.tookOver && { tookOver: { ...p.tookOver, name: nameOf(p.tookOver.from, p.tookOver.name) } }), name: changes.get(p.id)?.name ?? p.name, photo: changes.get(p.id)?.photo ?? p.photo, character: changes.get(p.id)?.character ?? p.character ?? characterFor(p.id) }))
    },
    updatePerson: (id: string, patch: { name?: string; photo?: string; character?: string }): Person => {
      run(`INSERT INTO people (id, name, photo, character) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO UPDATE
        SET name = COALESCE(excluded.name, name), photo = COALESCE(excluded.photo, photo), character = COALESCE(excluded.character, character)`, id, patch.name ?? null, patch.photo ?? null, patch.character ?? null)
      if (patch.photo) usePhoto(patch.photo, id)
      const person = store.people().find((p) => p.id === id)
      if (!person) throw new Error(`Unknown person ${id}`)
      return person
    },
    conversations: (): Conversation[] =>
      all<{ id: string; name: string; members: string; updates: Conversation['updates']; closed: string | null }>('SELECT id, name, members, updates, closed FROM conversations ORDER BY position')
        .map(({ closed, ...c }) => ({ ...c, members: JSON.parse(c.members) as Conversation['members'], ...(closed && { closed: true as const }) })),
    saveConversation: (c: Conversation): void => {
      run(`INSERT INTO conversations (id, position, name, members, updates, closed) VALUES (?, (SELECT COALESCE(MAX(position), 0) + 1 FROM conversations), ?, ?, ?, ?)
        ON CONFLICT (id) DO UPDATE SET name = excluded.name, members = excluded.members, updates = excluded.updates, closed = excluded.closed`, c.id, c.name, JSON.stringify(c.members), c.updates, c.closed ? 'yes' : null)
    },
    deleteConversation: (id: string): void => { run('DELETE FROM conversations WHERE id = ?', id) },
    signalSettings: (): string | null => get<{ value: string }>('SELECT value FROM signal_settings')?.value ?? null,
    setSignalSettings: (value: string): void => { run('INSERT OR REPLACE INTO signal_settings VALUES (1, ?)', value) },
    signalMessages: (): SignalRow[] => all<StoredSignal>('SELECT * FROM signal_messages ORDER BY rowid').map(signalFrom),
    signalMessage: (key: string): SignalRow | undefined => all<StoredSignal>('SELECT * FROM signal_messages WHERE key = ?', key).map(signalFrom)[0],
    signalMessagesIn: (state: SignalRow['state']): SignalRow[] => all<StoredSignal>('SELECT * FROM signal_messages WHERE state = ? ORDER BY rowid', state).map(signalFrom),
    /** The next one for the phone. */
    nextSignalMessage: (): SignalRow | undefined => all<StoredSignal>("SELECT * FROM signal_messages WHERE state = 'waiting' AND kind != 'phone' ORDER BY rowid LIMIT 1").map(signalFrom)[0],
    /**
     * The newest message of an agent that the phone has, or may have. Kept here, so that a restart doesn't forget it.
     * One of Signal's own conversation counts only when it has certainly arrived, and one from elsewhere also when it only may have.
     */
    lastSignalCopy: (since: string): SignalRow | undefined => all<StoredSignal>(`SELECT * FROM signal_messages WHERE tried IS NOT NULL AND at >= ?
      AND (kind = 'elsewhere' OR (kind = 'copy' AND state = 'sent' AND text NOT LIKE ?)) ORDER BY tried DESC LIMIT 1`, since, `${OWN_COPY}%`).map(signalFrom)[0],
    /** Counts the tries to send, over all messages. */
    trySignalMessage: (key: string): void => { run('UPDATE signal_messages SET tried = (SELECT COALESCE(MAX(tried), 0) + 1 FROM signal_messages) WHERE key = ?', key) },
    /** A try that certainly didn't arrive doesn't count. An earlier one may have. */
    undoSignalTry: (key: string, before: number | null): void => { run('UPDATE signal_messages SET tried = ? WHERE key = ?', before, key) },
    /** The message that has this time stamp on the phone. */
    signalMessageAt: (stamp: number): SignalRow | undefined =>
      all<StoredSignal>('SELECT * FROM signal_messages WHERE key = ? OR EXISTS (SELECT 1 FROM json_each(stamps) WHERE value = CAST(? AS INTEGER)) LIMIT 1', `phone:${stamp}`, String(stamp)).map(signalFrom)[0],
    /** False when it is there already. */
    addSignalMessage: (r: SignalRow): boolean => run('INSERT OR IGNORE INTO signal_messages (key, kind, chat, at, text, state, reason, stamps, item) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', r.key, r.kind, r.chat, r.at, r.text, r.state, r.reason, JSON.stringify(r.stamps), r.item),
    setSignalMessage: (key: string, state: SignalRow['state'], reason: string | null = null, stamps: number[] = []): void => { run('UPDATE signal_messages SET state = ?, reason = ?, stamps = ? WHERE key = ?', state, reason, JSON.stringify(stamps), key) },

    transaction: <T>(work: () => T): T => {
      db.exec('BEGIN')
      try {
        const result = work()
        db.exec('COMMIT')
        return result
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
    close: (): void => db.close(),
  }

  /** Adds the ready-made roles this database hasn't had yet, unless the user has one of the same name. */
  function offerRoles(): void {
    const offered = () => all<{ id: string }>('SELECT id FROM offered_roles').map((r) => r.id)
    const offer = (id: string) => run('INSERT OR IGNORE INTO offered_roles VALUES (?)', id)
    if (offered().length === 0 && store.roles().length > 0) FIRST_ROLE_IDS.forEach(offer)
    const before = offered()
    for (const role of DEFAULT_ROLES.filter((r) => !before.includes(r.id))) {
      if (!store.roles().some((r) => isSameRole(r.name, role.name))) store.saveRole(role)
      offer(role.id)
    }
  }

  // "Home" can't be deleted, so its absence means a new database.
  if (store.conversations().length === 0) firstConversations(config).forEach(store.saveConversation)
  // Until plan 137 it was called "Everything".
  store.conversations().filter((c) => c.id === 'everything' && c.name !== HOME).forEach((c) => store.saveConversation({ ...c, name: HOME }))
  store.transaction(offerRoles)
  // Also those of people who were removed, and from before EverTower kept a list.
  store.transaction(() => [...config.people, ...all<{ id: string; photo: string }>('SELECT id, photo FROM added UNION ALL SELECT id, photo FROM people WHERE photo IS NOT NULL')].forEach((p) => usePhoto(p.photo, p.id)))
  for (const { role } of config.people) {
    if (!store.roles().some((r) => isSameRole(r.name, role))) store.saveRole({ id: randomUUID(), name: role, description: '' })
  }
  return store
}
