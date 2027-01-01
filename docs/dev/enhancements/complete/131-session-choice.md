# 131: Choose a session once

**Status:** done (EVRTWR-131-ENH, asked for and built on 1 January 2027)

## The problem

When someone has several open sessions, a drop-down appeared in the message box. It didn't say what it was for, stayed after choosing, and the choice was forgotten after every message.

## What changes

- **It explains itself:** who has several sessions, what the choice decides, and which session gets the messages until then. Each session says whether it runs in the background or in a terminal, and its status.
- **It disappears after choosing.** The browser remembers the choice per person, by the ID of the session, so a new name doesn't matter.
- **It comes back when the chosen session is closed.** With several others open it asks again. With one left it says where messages go now, until the user clicks OK.
- **Answers still go to the session that asked.** When that isn't the chosen one, the box says so.
- **The profile** marks the chosen session and can change it.

## Not included

- The queue still waits while a worker has several open sessions, because two sessions could work on the same files.
- The choice belongs to the browser, as the other settings of the page do.
