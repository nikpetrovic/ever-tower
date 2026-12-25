# 024: "To you" waits at open questions

**Status:** complete (EVRTWR-024-ENH, 25 December 2026)

## Why

New messages pushed questions out of view before the user had answered them **[user]**.

## Behaviour

- While a question is open, the panel doesn't scroll by itself. A button says how many messages are below, and goes to the end.
- After an answer it goes to the next open question below, and never back up (changed in 028). When there is none, it goes to the end and follows new messages again **[user]**.
- It opens at the first open question **[call]**, or since 028 where the user was.
- An answer that still needs the console leaves its question open, but the panel moves on all the same **[call]**.
- Questions of closed sessions keep their mark, but don't hold the panel: they can't be answered there **[call]**.
- When a question is replaced by a newer one, the panel stays where it is, because the user may be reading or answering **[call]**.
- The main window works as before.
