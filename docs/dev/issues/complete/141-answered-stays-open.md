# 141: An answered question stays open on the Tasks page

**Status:** complete (EVRTWR-141-FIX, 1 January 2027)

**Problem:** the user answered a worker, who read the answer and went on. The task still said "Needs you", with the question and an empty text box, as if nothing had been sent.

**Cause:** an answer from EverTower approves nothing in Claude Code. A question for an approval therefore stays open until the worker's next reply, and the task followed the question. A worker who only paused, for example while a review was running, also counted as needing the user.

**Fix**

- `src/shared/answered.ts` finds what the user wrote after a question. One that wasn't sent doesn't count.
- **Task:** it needs the user only while a question has no answer. After that it is "In progress".
- **Answer:** it takes the place of the text box (`src/web/SentAnswer.tsx`) and says whether it was read. "Edit" and "Take back" do the same as "Edit" and "Remove" in the conversation. A question for an approval adds that the console still counts.
- **What you wrote:** everything the user wrote to the worker during the task stays below it, also after the worker's next reply and when the task is done. The newest three are shown first.
- **Paused:** a worker that stops without a question and without "TASK DONE" no longer waits for the user. The page shows its last words and "Write to ...".
- **Queue:** an answered question still holds the next task until the worker has gone on, so that it isn't interrupted, but it no longer counts as waiting for the user.

**Unchanged:** "To you" keeps a question for an approval open until the worker reacts. Agents still ask before they commit or merge.

**Limit:** a question is recognised by its wording. One that isn't recognised appears as "Paused", with the worker's words above it.
