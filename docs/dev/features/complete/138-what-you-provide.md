# 138: What you have to provide, and why an agent still waits

**Status:** complete (EVRTWR-138-FEAT, 1 January 2027)

## Why

A worker stood still although the user had answered: the question came from an older session, and the answer went to a newer one. And when an agent needed a key, the user had to find out alone what to put where.

## What changed

- **Answered is answered.** A question or a note is settled once the user has written to its agent later, in any session. A message to everyone settles nothing. A note of which only the day is known is settled from the next day on.
- **It approves nothing.** Within the same session, a question for an approval stays open after an answer from EverTower, as before. Settled only means that the queue goes on; agents still ask before they commit or merge.
- **Only you can provide this.** Agents write a code block called `needed` with `what`, `why`, `where` and `steps`. EverTower shows it as a red card, never behind "Show more", in the message, in "To you" and with the task. If the card would leave out a word, the block stays as it was written.
- **It's done, go on.** The button tells the session that asked. The agent checks it, without showing any secret, and goes on or says what is still missing. The message says that it approves nothing else, and contains the agent's words only as a short quote, so that they can't pass for the user's. "What is sent" shows it beforehand.
- **Every reason at once.** "Who is waiting" and the open project name all reasons why a queue stands still, such as several open sessions and a question.

The rule for the block is in the introduction that every agent gets, apart from liaisons, who don't contact the user. It forbids asking for a key, token or password in a message.

## Where

`src/shared/needed.ts`, `src/web/NeededCard.tsx`, `src/web/NeededDone.tsx`, `writtenTo` in `src/server/join.ts`, `holdUp` in `src/server/queue.ts`, `src/shared/waits.ts`.

## Limits

- An agent who wrote before this change, or ignores the rule, is recognised only by the wording of its question.
- EverTower doesn't check the key itself. The agent does.
