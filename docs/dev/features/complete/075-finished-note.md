# 075: Tell the phone when an agent has finished in its session

**Status:** done (EVRTWR-075-FEAT), approved by the user on 30 December 2026, built the next day

## Why

The user asks in Signal, approves in the Claude app, and expects to hear in Signal when the work is done. EverTower gives an answer to words typed directly in a session to no conversation (`chatsOf` in `src/server/join.ts`), so it doesn't go to the phone.

## What

When the user has typed directly in the session of an agent who is in the conversation with Signal, and that agent has finished, the phone gets one short note:

> Hugo W Tower has answered you in the session. Read it in the Claude app or in EverTower.

- The answer itself never goes through Signal, so the privacy rule of 068 stays as it is.
- It says "answered", not "finished": EverTower sees that a turn has ended, not whether all work is done.
- The Claude app is named only for Claude Code agents.
- No note when the answer came within a minute, because the user is still reading along, or when it is more than an hour old.
- An agent that works on in the background may answer several times, and each counts.
- One note per finished answer, never again after a restart, and none for what happened before Signal joined.
- No note when the answer is in the Signal conversation anyway.

## Tests

Typed in the session and in Signal, several answers in a row, a restart, an agent outside the conversation, a disconnected phone; no text of the answer in the note.
