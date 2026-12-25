# 002 — Agent message feed

Status: **complete** (EVRTWR-002-FEAT, approved and built on 2026-12-24). Follows from [001 kickoff](../../architecture/plan/001-ever-tower-kickoff.md).

Markers: **[user]** = decided by the user. **[call]** = proposed by the agent, open to correction.

## Intent

The user runs several AI agents in two repositories, ever-admin and ever-news. Each repo has a main worker and a liaison, and the liaisons talk to each other. The user wants to read every message that goes between the repositories, see how each liaison communicates with its own worker, and get a very short note about what the workers finished, without reading task logs.

## Goals

1. Every message between repos, complete and word for word **[user]**.
2. Communication between liaison and worker inside one repo **[user]**.
3. Very short updates from the main workers **[user]**.
4. Filters by person and message type, and saved conversations between 2, 3 or more chosen people **[user]**.
5. Agents shown as people, with a profile showing current and earlier work **[user]**.
6. New messages appear within about two seconds, without reloading.
7. Step 2: ask a liaison questions without interrupting it **[user: "maybe"]**.

## Non-goals

- Task logs, tool calls, subagent tasks and subagent reports **[user]**.
- User ↔ agent turns **[call]**.
- pi, cloud sessions, and GitHub issues opened by one repo in the other: later **[call]**.
- Stopping or steering agents.

## What would make this a failure

- A message between repos is missing, shortened or reworded without saying so.
- The feed fills with task noise.
- It interrupts an agent or changes any file belonging to Claude Code or the other repos.
- It is hard to read. The user rejected both intense colours and a pale, small, dense version.

## Approaches considered

| Approach | For | Against |
|---|---|---|
| **1. One small local app: Node + TypeScript, React + Vite page (picked by the user)** | One process to run; catches up after being off; no changes to Claude settings | Different page setup from ever-admin |
| 2. Next.js | Same tools as ever-admin | Poor fit for watching files all day; probably two processes |
| 3. Claude Code hooks push events | Fastest | Changes user settings; misses events while off; still needs files for history |

## What the user sees

The look follows mockup version 6, except for the font rules below, which the user changed after seeing the app: `.superpowers/brainstorm/91083-1798133938/content/tower-v6.html` (local, not in git). Its text is sample data.

- **Logo:** the outline of a round castle tower with a small lamp and a light grey beam that points diagonally down and fades out, above the name "EverTower" **[user]**. File: [`assets/evertower-icon.svg`](assets/evertower-icon.svg). Top left in every view, kept low in height. The browser tab uses the same icon **[call]**.
- **Sidebar:** saved conversations ("Everything", "Liaisons", one per repo team, "Worker updates", "+ New conversation") and people.
- **Three views** of the selection, switched at the top right: **List** (opens first), **Windows** (one column per saved conversation), **Lanes** (one column per person, arrows from sender to recipient).
- **Type filters:** Between repos, Within a repo, Updates.
- **Message:** photo, time, sender, recipient, full text. Background green for ever-admin, pink for ever-news, yellow for updates. Body text about 15.5px. All names and messages use the same normal font. Only code, paths, file names and names from code use a console-style font **[user]**. Bold text, lists, headings and code blocks are shown as such; the signs that make them (`**`, backticks) are hidden, the words never change. Messages of workers differ slightly from those of liaisons **[user]**: a coloured line at the left edge and a slightly stronger background **[call]**.
- **Order [call]:** oldest at the top, newest at the bottom, with day separators. The page follows new messages only when already at the bottom; otherwise it shows a "New messages" button.
- **New conversation:** pick two or more people, name it, choose whether to include their updates. It contains messages where both sender and recipient are chosen. Conversations can be renamed and deleted, and are saved in the database.
- **Short messages [user]:** a text over 160 characters shows only the summary its author sent with it, or its first sentence when there is none. "Show all" opens the exact text. No model is involved, so this uses no tokens.
- **Following [user]:** new messages slide in and the list scrolls to them. Scrolling up stops this and shows a "Follow" button with the number of new messages.
- **To you [user]:** a panel on the right with the notes under "Needs the user", newest first; finished ones are folded away. "Show in list" jumps to the note. In the list, open notes have an orange background, a thick line and "★ For you". A note is finished when it is marked `[done]` or `DONE`, or no longer under "Needs the user" **[call]**. The panel only reads; replies and urgent messages get their own design.
- **Profile** (click a photo): name, role, status, one line on current work, dated list of earlier work, and "Show only messages from …".

### People

A person belongs to a **role in a repo**, not to a session, so it survives new sessions and changing session names.

| Name **[user]** | Role |
|---|---|
| Alex W Admin | ever-admin worker |
| Robin L Admin | ever-admin liaison |
| Nora L News | ever-news liaison |
| Sam W News | ever-news worker |

- W = worker, L = liaison, last word = project.
- Technical roles have men's photos, and new liaisons women's **[user]** (changed in 037). Name and photo must match by gender **[user]**: Alex, Robin, Sam and Max are men, Nora is a woman. An existing agent never changes gender **[user]**.
- Faces are realistic portrait photos **[user]**, stored on this machine and bundled with the app **[call]**. Name and photo can be changed in the profile.
- If two worker sessions are open in one repo, both show as the same person; the profile lists the session names **[call]**.

## Where the data comes from

Checked on this machine on 2026-12-24 with Claude Code 2.1.358. These formats are internal to Claude Code and may change.

| Need | Source | Facts |
|---|---|---|
| Sent messages | `~/.claude/projects/<slug>/<session>.jsonl`, `assistant` records, `tool_use` named `SendMessage` | Input has `to`, `message`, `summary`. The matching tool result often has `msg_id`. |
| Received messages | Same files, `user` records with `origin.kind == "peer"` | Real cross-session messages have `msg_id`, `verifiedPeerPid`, `name`, `body`. Subagent reports also use `peer`, but have `senderTaskId`/`handback`: exclude them. |
| Role | `agent-setting` record, field `agentSetting` | `ever-admin-liaison` and `ever-news-liaison` on liaison sessions; absent on workers. |
| Repo | Project folder of the transcript | A session's `cwd` changes during work, so don't use the latest one. |
| Inbox notes | `<repo>/.claude/liaison/inbox.md` | Dated bullets under "Needs the user", "Needs the working agent", "For information". Edited in place, marked done. |
| Worker updates | `system` records, subtype `away_summary` | About 40 words. Only seen in interactive sessions. |
| Status | `claude agents --json --all` | `status` busy/idle, `state` working/blocked/done. |

Of 9 received cross-session messages, all 9 were matched to the sent one by text.

### Rules

- **Which projects [call]:** a config file lists repos and roles. It starts with ever-admin and ever-news. Worktrees inside a repo count as that repo. Messages between two sessions that are both outside the listed repos are ignored.
- **Outside sessions [call]:** a message between a listed person and a session from another project (for example ever-tower) is shown in "Everything" under that session's name, with a neutral background and the type Between repos. That session isn't a person: no profile, and not selectable for conversations. In Lanes the message sits in the listed person's lane.
- **Subagents:** sends to a subagent are excluded before any other rule. Recognise them by the recipient (a subagent id or name started by that session), not by a missing `msg_id`: some real cross-session sends also lack one.
- **One message, shown once:** join sent and received by `msg_id`, then by sender, recipient and text within a short time. The received `body` is the text shown. A sent message with no received copy is still shown, marked "delivery not confirmed".
- **Recipient names:** `to` may be a session name, a name with a `[ref]`, or a socket address. Resolve through the received copy first, then through known sessions. If it can't be resolved, show the raw address rather than dropping the message.
- **Type:** different repos = Between repos; same repo = Within a repo.
- **Inbox:** compare the file with the last saved version. Each new or changed bullet becomes a note. "Needs the user" is addressed to "you", the other two to the worker. Time is when the change was seen; existing bullets on first run carry only their date. The author is the liaison, unless the worker's transcript shows it editing the inbox at that moment **[call]**.
- **Notes for "you" [call]:** shown in every conversation that includes their author, whether or not updates are included. "You" isn't a selectable person; in Lanes the note sits in the author's lane.
- **Updates:** first sentence of the recap; drop the "Next…" part and the "(turn off recaps…)" hint. Label it **Update**, not Done: recaps are not tied to finished work. The user chose recaps over having workers write a line, because it is easier. A worker-written line can be added later.
- **Current work in the profile [call]:** status plus the person's latest update, message summary or note, with its time ("Idle. Last: … at 18:26"). It is not a live description of the task: that would need reading task logs or asking a model.
- **Earlier work in the profile:** workers use their updates; liaisons use the `summary` of messages they sent and their inbox notes.
- **Unknown or broken records:** skip, count and log them. Show a small warning on the page if records that look like messages can't be read, so a format change is noticed.

## How it runs

One Node process (Node 24, TypeScript), started with one command:

1. **Readers** follow the transcripts and inbox files, remembering the position in each file. They handle half-written last lines and new session files.
2. **Normaliser** turns records into messages, notes, updates and status, and joins duplicates.
3. **Store:** SQLite in `data/` (already ignored by git), readable only by the user's account. It keeps messages after Claude Code removes old transcripts. On first run it imports what exists.
4. **Local server** on `127.0.0.1` serves the page and pushes new items with Server-Sent Events.
5. **Page:** React + Vite.

Readers sit behind one small interface so pi can be added later.

## Privacy and safety

- Listens on `127.0.0.1` only, and rejects requests whose `Host` or `Origin` isn't its own, so other websites can't read it.
- Sends nothing outside. No remote fonts, images or analytics.
- Only reads `~/.claude` and the repos; never writes there.
- Shows message text as plain text, never as HTML.
- Text that looks like a password, key or token is masked until clicked **[call]**. Apart from hidden formatting signs, this is the only change to how a message's text is shown.
- Tests use invented transcripts, never real ones.

## Steps

**Step 1: the live feed.** Everything above.

**Step 2: ask a liaison.** A button in a liaison's profile opens a question window. ever-tower starts a **copy** of the session (`claude -p --resume <id> --fork-session`) limited to reading tools, so the original isn't interrupted.
- The copy knows what the liaison knew when it was made, and nothing later. The original never learns about the questions.
- Each question uses the user's Claude usage, and the content goes to Anthropic as in any Claude session. It runs only when the user asks.
- The copy creates its own transcript, written by Claude Code. The feed must recognise and ignore it.
- The options exist in the installed version, but this has **not been tried**. Step 2 starts with a small test and gets its own short design.

## Testing

Tests first, at least 80% coverage for reading, joining, inbox comparison and masking. An end-to-end test adds lines to an invented transcript and checks that the message appears on the page. Final check: compare the feed with the real cross-session messages on this machine.

## Left to the builder

Library choices, database tables, exact port, file-watching method, how often to check status, and masking patterns.
