# 157: The limit in pi is remembered with the session

**Status:** complete (EVRTWR-157-FIX, 2 January 2027)

156 remembered only in memory, by the name of the session and only for catching up. So the limit was forgotten after a restart of EverTower or a new name, and a normal message of an agent wasn't counted.

Now the time is saved in the database by the id of the session, in the one place through which every message with words of other agents goes to pi (`passText` in `src/server/outbox.ts`). Catching up asks there (`staysLimited`).

What still lifts the limit, on purpose: anything the user has written after it, and what EverTower sends for a decision of the user, such as a task they have put into the queue.

Follow-up: [158](158-one-after-another.md).
