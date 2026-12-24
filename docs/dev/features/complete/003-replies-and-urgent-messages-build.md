# Replies and urgent messages: build plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (native). Steps use checkboxes.

**Goal:** the user answers, tags and interrupts agents from the "To you" panel.
**Architecture:** the page posts a message to EverTower's server. The server saves it, starts one helper session per receiver (`claude -p`, `SendMessage` only) and records the result. The existing collector sees the message in the receiver's transcript and marks it as read.
**Tech stack:** as in 002, nothing new.
**Spec:** [003](003-replies-and-urgent-messages.md)
**Issue:** EVRTWR-003-FEAT (GitHub #2)

## Global constraints

- Helper: `claude -p --safe-mode --model haiku --tools SendMessage --allowedTools SendMessage --max-budget-usd 0.05 --name EverTower --no-session-persistence --output-format stream-json --verbose`, run with `execFile` (no shell), time limit 60 s.
- Nothing is sent without a click. No automatic repeat.
- Message text: 1 to 10,000 characters. It is stored and shown exactly as typed; an urgent one is sent with `URGENT` and a line break in front.
- No writes in other repos or in `~/.claude`. Tests use a fake `claude` program, never a real session.
- Agents' `AGENTS.md` files are changed only in Task 6, with the user's OK for each repo.

## Review focus

1. A double click or a reload while sending: the message goes out once.
2. The text contains instructions, `</text>`, quotes or `$(…)`: it arrives unchanged and nothing in it is carried out.
3. One of several receivers fails: the others still get it, and the panel says which one didn't.
4. EverTower is stopped while sending: afterwards the message shows as "not known whether it was sent", never as sent.
5. An agent closes between tagging and sending: a clear reason, and the text isn't lost.

---

### Task 1: The helper

**Files:** create `src/server/courier.ts`; test `tests/server/courier.test.ts`.

```ts
export type SendOutcome = { ok: true; msgId: string | null; exact: boolean } | { ok: false; reason: string }
export type Courier = (to: string, text: string) => Promise<SendOutcome>
export function createCourier(run: (args: string[]) => Promise<string>): Courier
```

- [ ] Tests, with recorded output shapes from the real test: success gives the `msg_id`; text changed by the helper gives `exact: false`; `success: false` with "No agent named" → "is not running"; "2 agents are named" → "Two sessions share this name. Rename one with /rename."; no tool call, time limit, broken output → a readable reason. The text is wrapped in a marker with a random id, so `</text>` in it can't end it early.
- [ ] Run (fail), build, run (pass), commit `feat: send a message to an agent`.

### Task 2: Store and show the user's messages

**Files:** modify `store.ts`, `join.ts`, `src/shared/types.ts`, `select.ts`; tests beside them.

```ts
interface Outgoing { id: string; at: string; to: string /* person id */; text: string; urgent: boolean; answers: string | null /* item id */
  state: 'sending' | 'sent' | 'read' | 'failed' | 'unknown'; reason: string | null; msgId: string | null }
// Item: via gains 'reply'; new field outgoing: { state, reason, urgent } | null
```

- [ ] Tests: a reply is one item from you to the person, before and after its copy appears in the transcript (matched by `msgId`, then it is `read`); a message from a session named `EverTower` that isn't in the store is shown as from an outside session, not as from you; replies appear in every conversation with their receiver; at start, `sending` becomes `unknown`.
- [ ] Run, build, run, commit `feat: show the user's own messages`.

### Task 3: Sending through the server

**Files:** create `src/server/outbox.ts`; modify `http.ts`, `collector.ts`, `main.ts`; tests `outbox.test.ts`, `http.test.ts`.

`POST /api/messages { id: uuid, to: { personId, session }[], text, urgent, answers }` → 202 and one stored message per receiver. The page makes the `id`; the same `id` twice sends once. `PersonState.sessions` supplies the allowed session names; anything else → 409 with the reason.

- [ ] Tests: sends to each receiver separately, side by side; one failure doesn't stop the others; repeated `id` sends once; a session that isn't running → 409; empty or too long → 400; state changes reach the page as events; a foreign origin → 403.
- [ ] Run, build, run, commit `feat: send replies through the server`.

### Task 4: Writing in the panel

**Files:** create `src/web/Composer.tsx`, `src/shared/tags.ts`; modify `ToYouPanel.tsx`, `App.tsx`, `styles.css`; tests `composer.test.tsx`, `tags.test.ts`.

- [ ] Tests: `@` opens the list, letters narrow it, arrows and Enter choose, Escape closes; an e-mail address opens nothing; several tags; **Answer** tags the author and shows the first line of the note; Send is off without a receiver or text; two open sessions → choose one; a likely secret asks first; the text stays after a failure and is cleared after success; states are shown as in the design, with "Not read yet…" after 60 s.
- [ ] Run, build, run, compare screenshots with the user's look rules (002), commit `feat: answer and tag agents in the panel`.

### Task 5: Urgent

**Files:** create `src/web/UrgentDialog.tsx`; modify `Composer.tsx`; test `urgent.test.tsx`; extend `tests/e2e/feed.spec.ts` with a fake `claude`.

- [ ] Tests: Send with Urgent sends nothing yet; the dialog shows the exact text and every running agent with status and current work; only tagged ones are ticked; "Interrupt these agents" sends to the ticked ones only; Cancel and Escape send nothing and keep the text. End to end: answer a note, see it become read, send an urgent message to two agents.
- [ ] Run, build, run, commit `feat: urgent messages`.

### Task 6: Prove it, and the agents' rule

- [ ] One real delivery to a throwaway session through the page. Never to the user's agents.
- [ ] Update `README.md` and `AGENTS.md` (EverTower can now send messages, and only that).
- [ ] One fresh reviewer for the whole branch, as in 002. One round of fixes.
- [ ] Show the user the exact `AGENTS.md` text and ask separately for ever-admin and ever-news before changing anything there.
- [ ] The user sends the first real message.
