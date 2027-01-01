# 142: Choose which duplicate session stays

**Status:** complete (EVRTWR-142-FEAT, 1 January 2027). The user approved that EverTower closes sessions this way.

**Why:** an agent with two open sessions holds up the queue, and it was hard to see which one could go, or how to close it.

## What the user sees

- "2 open sessions" on the agent's card, above its lane, and among the participants of a project. The Tasks page and the profile have "Choose which one stays".
- A window with every open session: what it does, what it said last, when it was last active. One is recommended: the one with the running task, then one at work, then one that waits for an answer, then the latest.
- "Keep this one", then a confirmation that names the session to be closed. It warns when that one waits for an answer.
- "Open again" shows the command. The browser remembers the last three for the profile.

## Safety

`src/server/closer.ts` ends a session only after the user's confirmation, and looks again right before. It refuses when the session:

- isn't idle, or Claude Code gives a status that EverTower doesn't know,
- still runs a command (a child process started from Claude Code's shell snapshot),
- had a helper that wrote something in the last two minutes,
- belongs to a process that isn't Claude Code.

It sends SIGTERM, never SIGKILL, and waits up to ten seconds. Sessions in the background end with `claude stop`. Only sessions of this agent can be closed, never the one to keep, and never pi or Copilot.

## Limits

- Text that was typed in the terminal but not sent is lost. The confirmation says so.
- A helper that thinks for more than two minutes without writing isn't noticed.
