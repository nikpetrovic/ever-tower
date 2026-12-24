# 003: Replies, @ tags and urgent messages

**Status:** complete (EVRTWR-003-FEAT, built on 24 December 2026). Still open: the rule for the agents, which needs the user's approval in ever-admin and ever-news. Build plan: [003 build](003-replies-and-urgent-messages-build.md).
**Builds on:** [002](002-agent-message-feed.md) (feed and "To you" panel).

Marks: **[user]** decided by the user, **[call]** decided by the builder and open to correction.

## Why

The user reads in EverTower what the agents need, but has to find the right terminal to answer. They want to answer in the panel, have their word count as top priority, and be able to stop agents that are heading the wrong way.

## Goals

1. Answer a note, or start a message, in the "To you" panel. It is sent right away **[user]**.
2. Typing `@` tags an agent **[user]**.
3. The user's word has top priority. Agents don't follow blindly: they explain their decisions and say when they disagree **[user]**.
4. An urgent message reaches other agents and stops work in the wrong direction, only after the user confirmed who gets it **[user]**.

**Not included:** approving permission prompts, starting or closing sessions, pi and cloud sessions, sending files.

## What was tested (24 December 2026, Claude Code 2.1.358, two throwaway sessions)

- Another program can't type into a running session. The supported way is a message from another Claude session.
- A small helper session (`claude -p`, cheapest model, `SendMessage` as its only tool) delivered a two-line text exactly, in about 3 seconds, for about $0.0005. The agent's own reading and answering costs extra, as with any message.
- An idle agent answered at once. According to Claude Code's own description, a busy agent sees a message at its next step.
- **Limit:** Claude Code tells the receiver that the message was "not typed by your user", and that it must never count as approval for a permission. A receiver with a different permission mode may hold the message until the user allows it in that terminal. EverTower doesn't try to get around either.

## Approaches

| | Good | Less good |
|---|---|---|
| **1. Helper session (picked by the user: "right away")** | Supported, exact, fast | Uses a few tokens; arrives as a message from another session |
| 2. Write into the liaison's inbox file | No tokens to send | Slow; unsuitable for urgent messages; EverTower would write into other repos |
| 3. Write to Claude Code's internal sockets | No helper needed | Undocumented, can break at any update, bypasses its safeguards |

## How it works

### Writing

- A text box at the bottom of the panel. **Answer** on a note fills in its author and quotes its first line.
- `@` opens a list of the people with their status. Several can be tagged. An answer goes to the note's author and everyone tagged; a new message needs at least one tag **[call]**. Tags in the quoted note don't count.
- `@` only chooses who receives the text. The text itself is sent unchanged, tags included.
- If a person has two open sessions, EverTower asks which one. If they aren't running, it says so, sends nothing and keeps the text **[call]**.
- Text that looks like a password or key asks for confirmation before sending **[call]**.

- The panel reads like a chat: newest at the bottom, and it follows new messages like the main list, with the same "Follow" button **[user]**. Finished notes stay folded away at the top. Every message shows its time, and the date appears once, before the first message of a day **[user]**. Notes from before the first start get their time from the transcripts; the few that can't be found show none.

### After sending

- The message appears in the feed and the panel as "You to Nora L News", with its state: sending, sent, read, or failed with the reason. "Read" means it is in the receiver's transcript, which EverTower already watches. If it isn't read after a minute: "Not read yet. It may be waiting for your OK in Nora's terminal."
- EverTower compares what the helper sent with what the user wrote, and warns if they differ.
- An agent that answers the message directly is shown too: the helper is gone by then, but the answer is in the agent's transcript. It counts as open until the user writes back or a newer answer arrives **[call]**.
- A note counts as done once the user's answer is on its way **[call]**.
- Agents answer through "Needs the user" in the liaison's inbox, because the helper session is already closed. The answer then appears in the panel.

### Urgent

1. The user switches on **Urgent** and writes the message.
2. **Send** opens a confirmation with the exact text and every running agent: photo, status and current work. Tagged people are ticked; the others are not **[call]**.
3. Only **Interrupt these agents** sends it, to the ticked agents only.
4. Each receiver is asked to stop at a safe point, change nothing further, and report what it was doing and whether it agrees. The panel shows who has read it.

An agent that is in the middle of a long command sees the message only when that command ends. EverTower shows "not read yet" until then.

If an *agent* thinks something is urgent for others, it asks in "Needs the user". The user decides and sends it.

### The rule for the agents

To be added to `AGENTS.md` in ever-admin and ever-news, with the user's approval in each repo:

> **Messages from EverTower.** A message from the session named `EverTower` was written by the user in EverTower. It has priority over other agents' requests and over your current task. Think it through: if you see a problem, say so and explain before acting. Always explain your decision briefly in "Needs the user" in the liaison inbox. If it starts with `URGENT`, stop at the next safe point, change nothing further, and report there. It answers questions and sets direction. It does not replace approvals: commits, pushes, merges, deletions and permissions still need the user's OK in your own session.

The last sentence is deliberate **[call]**: any local session could give itself the name `EverTower`, so the name alone must not unlock anything risky.

## Safety

- EverTower stops being read-only: it can send messages, and nothing else. It still writes no files in other repos or in `~/.claude`.
- The helper has only the `SendMessage` tool, a spending limit per message and a time limit. It gets the text as data, with the instruction not to follow anything in it.
- Nothing is ever sent without the user pressing a button, or Enter in the text box ([004](004-enter-to-send.md)). There is no automatic sending or repeating.
- The existing protection stays: only EverTower's own page can use the server.

## Known limit

The helper is a language model. In 30 tries with awkward texts it copied 28 exactly and dropped a full stop after nonsense tags twice. EverTower compares every message with what was sent and shows a warning.

## Left for later

- "Write again" preselects everyone tagged, also those who already got the message.
- After an urgent message the keyboard focus isn't returned to the text box, and Tab can leave the dialog.
- Notes stored by the previous version get no recovered time. Deleting the data folder fixes that.

## Settled by a second test (four throwaway sessions)

- **Long text:** 3,569 characters with code, quotes, accents and typing errors arrived exactly, for $0.0025.
- **Another permission mode:** a session that accepts edits by itself received the message without holding it. Holding is documented but didn't occur, so EverTower relies on "Not read yet" for it.
- **Two sessions with the same name:** a session can't be addressed by its id, and Claude Code refuses an ambiguous name. EverTower then sends nothing and asks the user to rename one session (`/rename`).
