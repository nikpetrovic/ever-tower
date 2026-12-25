# 033: No answer buttons when only the console counts

**Status:** complete (EVRTWR-033-ENH, 25 December 2026)

- When a question can only be answered in the console, its message has no "Yes", "No" or "Answer" **[user]**. It keeps the note that names the console, "Not needed" and "Show in list".
- When a part can be answered here, "Answer" stays, but there is no "Yes to all": it would include the approval **[call]**.
- Why the console: a message from EverTower reaches a Claude Code agent as a message from another session, which doesn't count as the user's approval. pi takes it as typed by the user, so its questions keep all buttons.
