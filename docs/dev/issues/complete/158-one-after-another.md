# 158: Messages to a session in pi go one after another

**Status:** complete (EVRTWR-158-FIX, 2 January 2027)

While a message with words of another agent was on its way to pi, its limit wasn't saved yet. What the user had written earlier could be brought in that moment without the limit, and lift it.

Now the limit is saved before the message is sent, and taken back only when it certainly didn't arrive. What EverTower itself brings to a session (messages of agents, and catching up) goes one after another (`alone` in `src/server/outbox.ts`). Messages the user sends now don't wait: they lift the limit anyway.

Follow-up: [159](159-check-before-sending.md).
