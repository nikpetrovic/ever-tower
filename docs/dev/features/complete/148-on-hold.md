# 148: On hold

**Status:** complete (EVRTWR-148-FEAT, 1 January 2027)

The user wants to set work aside without archiving it, and bring it back at any time **[user]**. The first case is the request "Game pages": two tasks done, a decision open, two tasks in the queue.

- A new status, `onHold`. A task on its own has **Put on hold**, a request has **Put the request on hold** for everything in it that hasn't begun.
- On hold, nothing starts, nothing holds up other tasks, and nothing counts as waiting for the user. A decision about a result rests too, because no task waits for it.
- **Put back into the queue** brings everything back at the end of the queue, in its order. An open decision then appears again. Like every start, only the user can do it, and only as the page showed it.
- Where it is: in the lane below the board, in the numbers at the top, and as "On hold" beside the name of the request. Coordinators see it in their list of tasks.

**Limits:**
- A task that a worker already has goes on. EverTower can't take it away in the middle of the work.
- Drafts that were put on hold go into the queue too when their request comes back.
