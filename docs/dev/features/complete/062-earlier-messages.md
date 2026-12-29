# 062: Show earlier messages only when wanted

**Status:** done (EVRTWR-062-FEAT, 29 December 2026), approved by the user

Marks: **[wish]** came through EverTower, **[call]** is my choice.

## Why

The page draws every message of the open conversation, and in conversations it measures each one while scrolling. On 29 December 2026 there were 944 messages (1.2 MB). The server needs about 10 ms for them, so the work in the browser is what grows.

## What changes

- A list shows its newest 100 messages **[call]**. At the top is **Show earlier messages**, which adds 100 more **[wish]**.
- The messages in view stay where they are when earlier ones are added.
- Never hidden: an unanswered question, the place where the reader was last time, and a message opened from somewhere else. The list then starts early enough to include it, without gaps **[call]**.
- While the reader is scrolled up, new messages don't remove old ones from the list. It gets short again when the conversation is opened the next time.
- This applies to conversations, List, Windows, Lanes and "To you".
- Nothing is deleted. Counters, profiles and editing still use all messages.

## How

`MessageList` cuts the list, so every view gets it. A small pure function in `src/shared` decides where the list starts. The server and the database stay as they are.

Loading only new messages from the server is not part of this: at 1.2 MB it gains little, and counters and questions need all messages. It becomes worthwhile if the measurement below shows that loading is slow.

## Tests

Tests first: fewer than 100, exactly 100 and more; an old open question; a remembered place; a message opened from another view; new messages while scrolled up; the position after "Show earlier messages". A browser test with 2,000 made-up messages measures opening and scrolling before and after, and the plan records both results.

## Measured

29 December 2026, 2,000 made-up messages in Chrome, middle value of five runs, page built from `develop` and from this branch:

| | Before | After |
|---|---|---|
| Opening Everything | 815 ms | 156 ms |
| Opening a conversation | 905 ms | 125 ms |
| 40 scroll steps in a conversation, time spent by the page | 146 ms | 13 ms |
| 40 scroll steps in Everything | 2 ms | 2 ms |

An old open question makes the list longer, because it always stays visible.
