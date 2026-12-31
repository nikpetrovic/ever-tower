# 124: See why a queue waits, and answer right there

**Status:** done (EVRTWR-124-ENH, approved and built on 31 December 2026)

## The problem

On 31 December 2026 four tasks sat in the queue and nothing happened. Alex was idle, but had two open questions, both about a week old. A worker with an open question gets no new task. The page said "Alex is waiting for an answer from you", but not which question, and there was nothing to click. The task in ever-news waited for one of Alex's tasks, so its lane named only that task and not the real reason.

## What changes

    ever-admin                                       3 in the queue
      Nothing starts: Alex has 2 questions for you.
      ┌────────────────────────────────────────────────────────┐
      │ Alex, 24 December  "Rain shown as mm over the next…"   │
      │ [Answer]  [Not needed]                       Show all  │
      ├────────────────────────────────────────────────────────┤
      │ Alex, 25 December  "Before you publish: …"             │
      │ [Answer]  [Not needed]                       Show all  │
      └────────────────────────────────────────────────────────┘

    ever-news                                        1 in the queue
      Waits for "Check that the dev server is ready" in ever-admin.
      That one waits for your answer to Alex.  [Go to it]

- **The questions themselves** are shown above the queue, oldest first, with their date. **Answer** and **Not needed** do the same as in "To you", and an answer that only counts in the console says so, as today.
- **The whole chain:** when a task waits for one in another project, the lane also says what that one waits for.
- **Other reasons get a next step too:**

| Reason | What the page offers |
|---|---|
| The worker isn't running | the command to start it, with a copy button |
| Several open sessions | which ones, and that all but one have to be closed |
| No worker yet | a button to **New candidate** |
| Still busy | nothing to do, it starts by itself |

- **Menu:** **Tasks** gets a mark when a queue waits for the user, not when it only waits for a busy worker.

## What stays

- An open question still holds the queue. Otherwise a worker could start something new while a decision about its last work is missing.
- Old questions aren't closed by themselves. Only the user knows whether they still matter.
- Nothing is sent or started without a click.

## How

- `holdUp` in `src/server/queue.ts` returns a reason with its kind, the person and the ids of the open questions, instead of only a sentence. The sentence stays for the coordinator.
- A new function follows the chain of waiting tasks to its first cause. It stops at a task it has already seen.
- `src/web/ProjectLane.tsx` and `TasksPage.tsx` show it. The question uses the existing answer box (`TaskAnswer.tsx`) where possible.

## Tests first

- Each reason has its kind, and names the right questions.
- A chain over two projects names the first cause. A circle of tasks doesn't hang.
- "Not needed" on the last open question starts the next task.
- A question of someone else in the project, such as the liaison, holds nothing.
- Browser: two open questions, close both on the Tasks page, and the stand-in worker gets the task.

## As built

- `src/shared/holdUps.ts` has the kinds of reasons, `src/web/QueueHold.tsx` shows them.
- A closed lane has one line, "2 questions from Alex hold the queue". The questions themselves are in the open lane, so that the page stays short.
- A lane now shows both: that one task waits for another, and why the rest of its queue doesn't start. Before, the first hid the second.
- The menu counts each queue that only the user can get going, besides drafts and tasks that need the user.
