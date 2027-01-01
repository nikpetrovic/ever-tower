# 145: Hand over only what the user has seen

**Status:** complete (EVRTWR-145-FIX, 1 January 2027)

**Problem:** the security review of 144 found three weak points in how questions about a result and their answers reach the next worker.

| Found | Now |
|---|---|
| An answer that arrived while the user was deciding could go along unseen | The page sends which messages it showed. When others have come, EverTower refuses, and the user looks again |
| Everything between the user and that worker counted, also from other conversations | Only messages linked to the result, and the answers in the same conversation. The list is saved with the decision, and nothing later is added |
| Questions and answers were in one quote with "Me:" and "The worker:", so a worker could write a line that looked like the user's | Each message is a part of its own. The worker's words are always quoted, line by line |

Messages that were never sent aren't handed over.

**Added by 146** (EVRTWR-146-FIX, after a second review): a reply to something typed in the terminal, to a colleague, or from another session doesn't count as an answer.

**Limit:** when the worker writes to the user by itself in the same conversation after the question, that is listed as an answer too. The user sees it before deciding.
