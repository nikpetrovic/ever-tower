# 154: Safer catching up

**Status:** complete (EVRTWR-154-FIX, 1 January 2027)

The security check of 153 found the same gap in an older place. Someone who comes back gets what was written while they were away, with the answers of the other agents, in a message of the user. That happened even while messages between agents were paused, and in pi without the limit it sets for messages of agents.

Now:

- **In pi** the answers still come, because whoever comes back needs them, but with that limit: the agent can only read and answer until the user writes again. An add-on that is too old for the limit gets only the user's own words.
- **While messages between agents are paused** only the user's own words come. The message says that answers are left out, and to ask the user before doing anything.
- In Claude Code and Copilot nothing else changes.

The decision is `hearsOthers` in `src/server/outbox.ts`, the same as for 153.

Answers of someone who has left the conversation since are still brought, because they were given to the user in it. What a colleague says after introducing the work to a candidate no longer belongs to that conversation (153).

Follow-up: [155](155-lock-stays.md).
