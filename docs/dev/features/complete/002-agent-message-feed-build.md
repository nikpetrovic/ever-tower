# Agent Message Feed Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A local page that shows, live and word for word, the messages between the ever-admin and ever-news agents, their inbox notes and short worker updates.

**Architecture:** One Node process polls Claude Code transcripts and the two inbox files, turns them into `Item`s, joins the sent and received copies in SQLite, and serves a React page that receives new items over Server-Sent Events. Parsing, joining, filtering and masking are pure functions; file access, the database and HTTP sit in separate files.

**Tech Stack:** Node 24 (runs the TypeScript directly, built-in `node:sqlite`), TypeScript, Fastify + `@fastify/static`, zod, React, Vite, Vitest, Playwright.

**Spec:** [`002-agent-message-feed.md`](002-agent-message-feed.md)

**Scope:** Step 1 of the spec. Step 2 (ask a liaison) gets its own design and plan.

## Global Constraints

- Listen on `127.0.0.1` only. Reject any request whose `Host`, or `Origin` when present, isn't ever-tower's own.
- Never write to `~/.claude` or to the watched repos.
- The running app makes no outside requests: no remote fonts, images or analytics.
- Message text is shown unchanged and as plain text, never as HTML. Masking likely secrets until clicked is the only exception.
- Task logs, tool calls, subagent traffic and user ↔ agent turns never appear.
- A new message appears within 2 seconds.
- Names: `Alex W Admin`, `Robin L Admin`, `Nora L News`, `Sam W News`. Women's photos only for liaisons; workers get men's photos. Name and photo match by gender: Alex, Robin and Sam are men, Nora is a woman.
- Look: mockup `.superpowers/brainstorm/91083-1798133938/content/tower-v6.html` (local file). Body text 15.5px. Names and text written by workers use `ui-monospace, "SF Mono", Menlo, Consolas, monospace` at 15px, in all three views; liaisons keep the normal font. (The font rule changed later: see "Message" in the design.)
- Tests use invented transcripts, never real ones. At least 80% coverage for `src/server` and `src/shared`.
- Server TypeScript must run without a build step: type-only syntax, `import type`, `.ts` in import paths.
- Work on `feature/002-agent-message-feed`. Commit steps apply only once the user has allowed commits; otherwise leave the work uncommitted and continue.
- Check current library docs (Context7) before using Fastify, Vite, Vitest and React APIs.

## Review Focus

1. **A copied or resumed session** repeats old records in a new file: each message still appears once (Task 4).
2. **A half-written last line, or a file that shrinks or is replaced**: nothing is lost, duplicated or crashes (Task 1).
3. **A neighbouring project with a similar path** (`ever-admin-ui` next to `ever-admin`) isn't taken for ever-admin (Task 1).
4. **An inbox bullet marked done or moved to another section** gives one edited note or none, not a flood (Task 3).
5. **Starting ever-tower twice, or with the port taken**: a clear message and exit, with the database unharmed (Task 6).

## Files

| File | Responsibility |
|---|---|
| `ever-tower.config.json` | Repos, liaison agent names, people, port |
| `src/shared/types.ts` | Types used by server and page |
| `src/shared/select.ts` | Which items a conversation and its filters show |
| `src/shared/mask.ts` | Find likely secrets in text |
| `src/server/config.ts` | Load and check the config; map a folder to a repo |
| `src/server/tail.ts` | Read new complete lines from growing files |
| `src/server/transcript.ts` | Transcript line → raw events |
| `src/server/inbox.ts` | Compare inbox versions → notes |
| `src/server/store.ts` | SQLite: items, sessions, positions, conversations, people |
| `src/server/join.ts` | Raw events → items; joining and names |
| `src/server/status.ts` | `claude agents` output → person status |
| `src/server/collector.ts` | Polling loop connecting the parts |
| `src/server/http.ts`, `main.ts` | API, live events, start-up |
| `src/web/*` | Page: `App`, `Sidebar`, `ListView`, `WindowsView`, `LanesView`, `Profile`, `ConversationDialog`, `MessageText`, `Logo`, `useTower`, `styles.css` |
| `src/web/public/faces/*.jpg` | Default photos |
| `tests/**` | Mirrors `src`; `tests/fixtures.ts` builds invented records |

---

### Task 1: Project setup, config and file reading

**Files:** Create `package.json`, `tsconfig.json`, `vitest.config.ts`, `ever-tower.config.json`, `src/shared/types.ts`, `src/server/config.ts`, `src/server/tail.ts`. Test: `tests/server/config.test.ts`, `tests/server/tail.test.ts`.

**Interfaces — Produces:**

```ts
// types.ts
export type Role = 'worker' | 'liaison'
export type Status = 'working' | 'waiting' | 'idle' | 'offline'
export interface Person { id: string; repo: string; role: Role; name: string; photo: string }
export type Party =
  | { type: 'person'; personId: string }
  | { type: 'you' }
  | { type: 'outside'; name: string }
export interface Item {
  id: string
  kind: 'cross' | 'within' | 'update'
  via: 'message' | 'note' | 'recap'
  at: string            // ISO time
  dateOnly: boolean     // true for inbox bullets that existed on first run
  from: Party
  to: Party | null      // null for updates
  text: string
  summary: string | null
  delivery: 'confirmed' | 'unconfirmed' | 'failed' | null  // null unless via 'message'
  edited: boolean
}
export interface Conversation { id: string; name: string; members: string[] | 'all'; updates: 'none' | 'with' | 'only' }
export interface PersonState { personId: string; status: Status; sessions: string[] }
export interface TowerState { people: Person[]; states: PersonState[]; conversations: Conversation[]; items: Item[]; warnings: string[] }

// config.ts
export interface RepoConfig { name: string; path: string; liaisonAgent: string }
export interface Config { port: number; claudeDir: string; dataDir: string; repos: RepoConfig[]; people: Person[] }
export function loadConfig(file: string): Config              // resolves relative paths and "~"
export function repoForPath(config: Config, cwd: string): RepoConfig | null

// tail.ts
export interface Position { offset: number; inode: number }
export function readNewLines(file: string, from: Position | null): { lines: string[]; position: Position }
```

- [ ] **Step 1: Set up the project.** `"type": "module"`, scripts `start` (`node src/server/main.ts`), `build`, `dev`, `test`, `test:e2e`, `typecheck`. Config: port `4317`, repos `../ever-admin` and `../ever-news` with liaison agents `ever-admin-liaison` and `ever-news-liaison`, person ids `admin-worker`, `admin-liaison`, `news-liaison`, `news-worker` with the four names, `claudeDir` `~/.claude`, `dataDir` `data`.

- [ ] **Step 2: Write the failing tests**

```ts
// config.test.ts — repos at /x/ever-admin and /x/ever-news
expect(repoForPath(c, '/x/ever-admin')?.name).toBe('ever-admin')
expect(repoForPath(c, '/x/ever-admin/.claude/worktrees/spec-1')?.name).toBe('ever-admin')
expect(repoForPath(c, '/x/ever-admin-ui')).toBeNull()
expect(() => loadConfig(fileWithoutRepos)).toThrow(/repos/)

// tail.test.ts
// 'returns complete lines and keeps a half line for later'
write('a\nb\nhal');  const r1 = readNewLines(f, null);         expect(r1.lines).toEqual(['a', 'b'])
append('f\n');       const r2 = readNewLines(f, r1.position);  expect(r2.lines).toEqual(['half'])
// 'nothing new gives no lines'
expect(readNewLines(f, r2.position).lines).toEqual([])
// 'keeps characters split across reads': append the bytes of 'š\n' in two halves → ['š']
// 'starts again when the file shrinks or is replaced'
replaceWithNewFile('z\n'); expect(readNewLines(f, r2.position).lines).toEqual(['z'])
```

- [ ] **Step 3: Run** `npm test` — expected: FAIL, modules missing.
- [ ] **Step 4: Implement.** Validate the config with zod. `readNewLines` works in bytes and moves `offset` only past the last newline.
- [ ] **Step 5: Run** `npm test && npm run typecheck` — expected: PASS.
- [ ] **Step 6: Commit** `feat: project setup, config and file reading`

---

### Task 2: Read transcripts

**Files:** Create `src/server/transcript.ts`, `tests/fixtures.ts`. Test: `tests/server/transcript.test.ts`.

**Interfaces — Produces:**

```ts
export type RawEvent =
  | { type: 'session'; sessionId: string; cwd?: string; agent?: string; name?: string }
  | { type: 'subagent'; sessionId: string; ids: string[] }
  | { type: 'sent'; sessionId: string; toolUseId: string; at: string; to: string; text: string; summary: string | null }
  | { type: 'sentResult'; sessionId: string; toolUseId: string; ok: boolean; msgId: string | null }
  | { type: 'received'; sessionId: string; recordId: string; at: string; msgId: string | null; fromAddress: string; fromName: string | null; text: string }
  | { type: 'recap'; sessionId: string; recordId: string; at: string; text: string }
  | { type: 'inboxTouch'; sessionId: string; at: string }
export interface ParseResult { events: RawEvent[]; problem: string | null }
export function parseLine(line: string): ParseResult
export function shortUpdate(recap: string): string
```

Mapping:

| Record | Event |
|---|---|
| any with `cwd`; `agent-setting`; `agent-name`, `custom-title`, `ai-title` | `session` |
| `assistant` → `tool_use` `SendMessage` | `sent` (`message` that isn't a string → its JSON) |
| `user` → `tool_result` | `sentResult`; `ok` is false when `is_error` or `toolUseResult.success === false`; `msgId` from `toolUseResult.msg_id` |
| `tool_use` `Agent` with a `name`; its result's `toolUseResult.agentId` | `subagent` |
| `user` with `origin.kind === 'peer'`, without `senderTaskId` or `handback` | `received`, text from `origin.body` |
| `system` / `away_summary` | `recap` |
| any `tool_use` whose input contains `.claude/liaison/inbox.md` | `inboxTouch` |

Other records give no events. `sentResult` is emitted for every tool result; Task 4 ignores those without a matching `sent`.

- [ ] **Step 1: Write the failing tests**, one per table row using `fixtures.ts`, plus:

```ts
expect(parseLine(subagentHandback).events.filter(e => e.type === 'received')).toEqual([])
expect(parseLine(received('Line 1\n<b>x</b>  two spaces')).events).toContainEqual(expect.objectContaining({ text: 'Line 1\n<b>x</b>  two spaces' }))
expect(parseLine('{broken')).toEqual({ events: [], problem: expect.any(String) })
expect(parseLine(unknownRecordType)).toEqual({ events: [], problem: null })
expect(parseLine(peerRecordWithoutBody).problem).toMatch(/message/)

expect(shortUpdate('Built docs/a.md v2.1 and merged it. Next, tell me what to do. (turn off recaps in /config)')).toBe('Built docs/a.md v2.1 and merged it.')
expect(shortUpdate('All tests pass')).toBe('All tests pass')
```

- [ ] **Step 2: Run** `npm test -- transcript` — expected: FAIL.
- [ ] **Step 3: Implement.** A sentence ends at `.`, `!` or `?` followed by whitespace and a capital letter or `(`, or at the end of the text.
- [ ] **Step 4: Run** `npm test -- transcript` — expected: PASS.
- [ ] **Step 5: Commit** `feat: read messages and recaps from transcripts`

---

### Task 3: Compare inbox versions

**Files:** Create `src/server/inbox.ts`. Test: `tests/server/inbox.test.ts`.

**Interfaces — Produces:**

```ts
export interface InboxNote { section: 'user' | 'worker' | 'info'; text: string; date: string | null; edited: boolean }
export function parseInbox(markdown: string): InboxNote[]          // edited is always false here
export function compareInbox(before: string | null, after: string): InboxNote[]
```

- [ ] **Step 1: Write the failing tests**

```ts
const v1 = '# Inbox\n\n## Needs the user\n\n- 2026-01-02 Pick a colour\n  for the button\n\n## Needs the working agent\n\n## For information\n- 2026-01-01 Started\n'
expect(parseInbox(v1)).toEqual([
  { section: 'user', text: '2026-01-02 Pick a colour\n  for the button', date: '2026-01-02', edited: false },
  { section: 'info', text: '2026-01-01 Started', date: '2026-01-01', edited: false }])
expect(compareInbox(null, v1)).toHaveLength(2)
expect(compareInbox(v1, v1)).toEqual([])
expect(compareInbox(v1, withNewBullet)).toEqual([expect.objectContaining({ edited: false })])
// marked done: '- [done 2026-01-03] 2026-01-02 Pick a colour…' → exactly one note, edited: true
// text added at the end of a bullet → exactly one note, edited: true
// bullet moved to another section, text unchanged → []
// bullet deleted → []
```

- [ ] **Step 2: Run** `npm test -- inbox` — expected: FAIL.
- [ ] **Step 3: Implement.** A bullet runs until the next top-level `- ` or heading. Unchanged = same text anywhere in `before`. Edited = its first 40 characters, after removing a leading `[done …]` and date, match a bullet that disappeared from `before`.
- [ ] **Step 4: Run** `npm test -- inbox` — expected: PASS.
- [ ] **Step 5: Commit** `feat: detect new and changed inbox notes`

---

### Task 4: Store and join

**Files:** Create `src/server/store.ts`, `src/server/join.ts`. Test: `tests/server/store.test.ts`, `tests/server/join.test.ts`.

**Interfaces**
- Consumes: `RawEvent`, `shortUpdate`, `InboxNote`, `repoForPath`, the shared types.
- Produces:

```ts
// store.ts
export function openStore(file: string, config: Config): Store     // ':memory:' in tests
export interface Store {
  upsertItem(item: Item): void;  items(): Item[]
  position(file: string): Position | null;  setPosition(file: string, p: Position): void
  inboxText(repo: string): string | null;  setInboxText(repo: string, text: string): void
  people(): Person[];  updatePerson(id: string, patch: { name?: string; photo?: string }): Person
  conversations(): Conversation[];  saveConversation(c: Conversation): void;  deleteConversation(id: string): void
  transaction<T>(fn: () => T): T
  close(): void
}
// join.ts
export function createJoiner(store: Store, config: Config): {
  apply(event: RawEvent): Item[]        // items created or changed
  applyNote(repo: string, note: InboxNote, seenAt: string, firstRun: boolean): Item
  personForSession(sessionId: string): string | null
}
```

Rules:
- Person: repo from the session's **first** `cwd`; liaison if `agent` equals the repo's `liaisonAgent`, otherwise worker.
- Item id: `toolUseId` for sent messages, `msgId` (else `recordId`) for received-only ones, `recordId` for recaps, a hash of repo + text for notes.
- Join on `msgId`; else same sender and text within 10 minutes. The received text and the sender's time win.
- `to` is resolved in this order: the received copy's session, session name (ignoring a trailing ` [ref]`), liaison agent name, socket address seen as a `fromAddress`, else `outside` with the raw value.
- A `to` that matches `/^a[0-9a-f]{16}$/` or one of that session's `subagent` ids is dropped first.
- Both ends outside the listed repos: dropped. One end outside: `cross`.
- Notes: from the repo's liaison, or its worker when only the worker has an `inboxTouch` in the 10 seconds before `seenAt`. `user` → `you`; `worker` and `info` → the worker. On first run, `at` is the bullet's date with `dateOnly: true`.
- Recaps become updates only for workers. Skip one whose text equals that person's previous update.

- [ ] **Step 1: Write the failing store tests:** items, positions, conversations and people survive closing and reopening a file; `upsertItem` twice with one id keeps one row; a new database holds the five conversations Everything (`'all'`, `with`), Liaisons (`none`), ever-admin team (`with`), ever-news team (`with`), Worker updates (`only`); a changed name survives reopening; the database file mode is `0600`.

- [ ] **Step 2: Write the failing join tests**

```ts
it('shows a message once when both copies are read, in either order')      // 1 item, 'confirmed'
it('joins without msg_id when sender and text match')
it('keeps two identical texts sent an hour apart as two items')
it('keeps a sent message with no received copy as unconfirmed')
it('marks a refused send as failed')
it('does not repeat messages when a copied session replays old records')   // same toolUseId and msgId, new sessionId → still 1 item
it('ignores messages to subagents, by id and by name')
it('shows a cross-session send that has no msg_id')
it('names an ever-tower session as outside and keeps the message')
it('drops messages between two outside sessions')
it('marks same-repo messages as within')
it('gives a note to you, and to the worker')
it('credits the worker when only the worker touched the inbox')
```

- [ ] **Step 3: Run** `npm test -- store join` — expected: FAIL.
- [ ] **Step 4: Implement.** Keep the session, subagent and pending-send facts in the database too, so joining works across restarts.
- [ ] **Step 5: Run** `npm test -- store join` — expected: PASS.
- [ ] **Step 6: Commit** `feat: store and join messages`

---

### Task 5: Collector and status

**Files:** Create `src/server/status.ts`, `src/server/collector.ts`. Test: `tests/server/status.test.ts`, `tests/server/collector.test.ts`.

**Interfaces**
- Consumes: Tasks 1–4.
- Produces:

```ts
export function parseAgents(json: string): { sessionId: string; name: string; status: Status }[]
export type TowerEvent = { type: 'items'; items: Item[] } | { type: 'states'; states: PersonState[] } | { type: 'warnings'; warnings: string[] }
export function createCollector(deps: { config: Config; store: Store; listAgents: () => Promise<string> }): {
  tick(): Promise<void>;  start(): void;  stop(): void
  states(): PersonState[];  warnings(): string[]
  subscribe(fn: (e: TowerEvent) => void): () => void
}
```

Status mapping: `state: 'blocked'` or `status: 'waiting'` → `waiting`; `busy` → `working`; `idle` → `idle`; `state: 'done'` or no `pid` → `offline`, unless blocked. With several sessions the order is waiting, working, idle, offline.

- [ ] **Step 1: Write the failing tests**

```ts
// status: each mapping row; invalid JSON → []; two worker sessions (idle + busy) → 'working', both names listed
// collector, in a temporary folder:
it('imports existing transcripts and inbox bullets on the first tick')
it('emits only the new item when a line is appended')
it('finds a transcript file created after start')
it('does not repeat items after a restart with the same database')
it('ignores the subagents folder and projects outside the config')
it('keeps going and warns when one file cannot be read')
it('warns when records that look like messages cannot be parsed')
it('keeps the last known status when listing agents fails')
```

- [ ] **Step 2: Run** `npm test -- status collector` — expected: FAIL.
- [ ] **Step 3: Implement.** Every second, check `projects/*/*.jsonl` and both inbox files; every five seconds, run `claude agents --json --all` with `execFile` and a 4 second timeout. Never overlap ticks. Save a file's position in the same transaction as its items. A transcript with no listed repo is still read, because it may hold one side of an outside message.
- [ ] **Step 4: Run** `npm test -- status collector` — expected: PASS.
- [ ] **Step 5: Commit** `feat: watch transcripts, inboxes and status`

---

### Task 6: Local server

**Files:** Create `src/server/http.ts`, `src/server/main.ts`. Test: `tests/server/http.test.ts`.

**Interfaces**
- Consumes: `Store`, collector.
- Produces: `buildServer(deps: { config: Config; store: Store; collector: Collector }): FastifyInstance` and these routes:

| Route | Result |
|---|---|
| `GET /api/state` | `TowerState` |
| `GET /api/events` | Server-Sent Events, each `data:` a `TowerEvent` |
| `POST /api/conversations`, `PATCH` and `DELETE /api/conversations/:id` | create, rename, delete |
| `PATCH /api/people/:id` | `{ name }` |
| `PUT /api/people/:id/photo` | JPEG, PNG or WebP body, up to 2 MB, saved in `data/faces` |
| `GET /faces/*`, `GET /*` | photos; the built page |

- [ ] **Step 1: Write the failing tests**

```ts
it('returns the state')
it('sends a new item to a connected client')
it('rejects a foreign Host')            // 403
it('rejects a foreign Origin')          // 403
it('refuses a conversation with fewer than two people')   // 400 with a readable message
it('refuses an unknown person id')      // 400
it('will not delete or rename Everything')                // 400
it('refuses a photo that is too large or not an image')   // 413 / 415
it('exits with a clear message when the port is taken')   // run main.ts twice: second exits 1, stderr names port 4317, first still answers
```

- [ ] **Step 2: Run** `npm test -- http` — expected: FAIL.
- [ ] **Step 3: Implement.** Check inputs with zod. `main.ts` takes the port **before** opening the database or starting the collector, and closes all three on Ctrl+C.
- [ ] **Step 4: Run** `npm test -- http` — expected: PASS.
- [ ] **Step 5: Commit** `feat: local server with live updates`

---

### Task 7: Page with List view and conversations

**Files:** Create `src/shared/select.ts`, `src/shared/mask.ts`, `vite.config.ts`, `src/web/index.html`, `main.tsx`, `App.tsx`, `useTower.ts`, `Sidebar.tsx`, `ListView.tsx`, `MessageText.tsx`, `ConversationDialog.tsx`, `Logo.tsx`, `styles.css`, `src/web/public/favicon.svg` (both from `assets/evertower-icon.svg` next to this plan; crop the favicon to the tower and lamp), four files in `src/web/public/faces/`. Test: `tests/shared/select.test.ts`, `tests/shared/mask.test.ts`, `tests/web/list.test.tsx`.

**Interfaces — Produces:**

```ts
export interface Filters { kinds: Set<Item['kind']>; onlyFrom: string | null }
export function selectItems(items: Item[], c: Conversation, f: Filters): Item[]   // sorted by time
export function findSecrets(text: string): { start: number; end: number }[]
export function useTower(): { state: TowerState | null; connected: boolean }
```

- [ ] **Step 1: Write the failing tests**

```ts
// select
it('needs both sender and recipient in the conversation')
it('adds updates for "with", shows only updates for "only", none for "none"')
it('shows a note to you wherever its author is a member, even with updates "none"')   // but not in "only"
it('shows outside messages only in Everything')
it('applies kind and person filters together')

// mask
for (const s of [`sk-${'a1B2'.repeat(8)}`, `ghp_${'a1B2'.repeat(9)}`, 'AKIA' + 'ABCD1234EFGH5678', 'password=hunter2secret', 'postgres://u:pw123456@host/db'])
  expect(findSecrets(`x ${s} y`)).toHaveLength(1)
for (const s of ['commit 2469d93', 'precipChancePct is optional', 'docs/dev/features/plan/025-location.md', 'the password rule'])
  expect(findSecrets(s)).toEqual([])

// list
it('renders text exactly, keeps line breaks, and shows <b> as characters')
it('shows the EverTower logo')      // again in Task 8 for Windows, where it sits in the top bar
it('marks messages of workers, so that they can look slightly different')   // class "worker" on worker items, absent on liaison items
it('hides a secret until it is clicked')
it('labels notes, edited notes, updates, and unconfirmed or failed messages')
it('stays in place when a message arrives while scrolled up, and offers "New messages"')
it('creates a conversation from two chosen people')
```

- [ ] **Step 2: Run** `npm test -- select mask list` — expected: FAIL.
- [ ] **Step 3: Implement.** Take sizes, colours and layout from the mockup; outside messages get a neutral grey. Labels: `(note)`, `(edited note)`, `Update`, `Delivery not confirmed`, `Not delivered`. Day headings between dates; `dateOnly` items show no time. `useTower` loads `/api/state` again after each reconnect and shows "Reconnecting…" meanwhile. Warnings appear as one line above the messages. Long unbroken text wraps.
- [ ] **Step 4: Add photos.** Free-licence portraits at 200×200: men for Alex, Robin and Sam, a woman for Nora. Note the source of each in `src/web/public/faces/SOURCES.md`. Look at each picture before using it.
- [ ] **Step 5: Run** `npm test && npm run build` — expected: PASS.
- [ ] **Step 6: Commit** `feat: page with list view and conversations`

---

### Task 8: Windows, Lanes and profile

**Files:** Create `src/web/WindowsView.tsx`, `src/web/LanesView.tsx`, `src/web/Profile.tsx`, `src/web/lanes.ts`, `src/shared/profile.ts`; modify `App.tsx`, `styles.css`. Test: `tests/web/views.test.tsx`, `tests/shared/profile.test.ts`.

**Interfaces — Produces:**

```ts
export function laneSpan(item: Item, order: string[]): { from: number; to: number; arrow: 'left' | 'right' | null }
export function profileOf(personId: string, items: Item[], state: PersonState): { now: string; earlier: { at: string; text: string }[] }
```

- [ ] **Step 1: Write the failing tests**

```ts
const order = ['admin-worker', 'admin-liaison', 'news-liaison', 'news-worker']
expect(laneSpan(newsWorkerToAdminWorker, order)).toEqual({ from: 0, to: 3, arrow: 'left' })
expect(laneSpan(adminLiaisonToYou, order)).toEqual({ from: 1, to: 1, arrow: null })
expect(laneSpan(outsideToNewsLiaison, order)).toEqual({ from: 2, to: 2, arrow: null })

expect(profileOf('news-worker', items, idle).now).toBe('Idle. Last: Removed old settings. at 18:26')
// a liaison's earlier work uses message summaries and its own notes; newest first
// no activity yet → now is 'Idle.' and earlier is []
it('shows one window per saved conversation except Everything')
it('opens the profile from a photo and filters with "Show only messages from Nora L News"')
it('saves a changed name')
it('lists both session names when two workers are open')
```

- [ ] **Step 2: Run** `npm test -- views profile` — expected: FAIL.
- [ ] **Step 3: Implement** from the mockup. A liaison message without a summary uses the first 80 characters of its text. Remember the chosen view and conversation in `localStorage`.
- [ ] **Step 4: Run** `npm test && npm run build` — expected: PASS.
- [ ] **Step 5: Commit** `feat: windows, lanes and profiles`

---

### Task 9: Prove it works

**Files:** Create `playwright.config.ts`, `tests/e2e/feed.spec.ts`; modify `README.md`, `AGENTS.md`.

- [ ] **Step 1: Write the end-to-end test.** Start ever-tower with a temporary config, an invented `claudeDir` and a fake agent list. Append a sent record: the message appears within 2 seconds as unconfirmed. Append the received copy: still one message, now confirmed. Change the inbox: a note appears. Create a conversation and switch through all three views. Assert that the page made no request to another host.
- [ ] **Step 2: Run** `npm run test:e2e` — expected: PASS.
- [ ] **Step 3: Run** `npm test -- --coverage` — expected: at least 80% for `src/server` and `src/shared`.
- [ ] **Step 4: Compare with the real data.** With a throwaway script outside the repo that prints counts only, count real cross-session messages in the transcripts independently of `parseLine`, and compare with ever-tower's items. Every one must be present, with identical text. Nothing from subagents may appear.
- [ ] **Step 5: Check safety.** `lsof -nP -iTCP:4317 -sTCP:LISTEN` shows only `127.0.0.1`. `git status` in ever-admin and ever-news is the same before and after a run.
- [ ] **Step 6: Look at it.** Take screenshots of all three views and a profile with real data, compare them with the mockup, and show the user.
- [ ] **Step 7: Update the docs.** `README.md`: what it does, `npm install`, `npm run build`, `npm start`, the address, how to add a repo, where data is kept and how to delete it. `AGENTS.md`: project layout and test commands.
- [ ] **Step 8: Finish.** After the user accepts it, move both 002 files to `docs/dev/features/complete/`, then commit `docs: complete 002`.
