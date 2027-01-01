# 150: Safer on hold

**Status:** complete (EVRTWR-150-FIX, 1 January 2027)

The security review of 149 found these:

| Found | Now |
|---|---|
| A draft that went on hold with its request was queued when the request came back, though the user never started it | It is remembered as a draft and comes back as one. The button says so |
| A reply counted as an answer to the user although another agent's message was read after theirs, or theirs wasn't read yet | What the session read last before the reply decides, from its own record (`lastHeard` in `src/server/store.ts`) |
| The same for what was typed in the terminal | The same rule |
| A block quoted inside another block of code was carried out | Only a block that stands for itself counts |
| A card could take the place of a longer block and hide its other words | A card appears only for a block that is nothing else |

**Limit:** tasks that were put on hold with 148 or 149 don't have the note that they were drafts, and go into the queue when they come back.
