# 066: "Is working" covers a message, and read messages count as new

**Status:** done (EVRTWR-066-FIX, 29 December 2026), reported by the user

## "Is working"

- **Seen:** the line covered the user's last message, and took the whole width with a border.
- **Cause:** the line made the list smaller. When it went away, the list moved up a little and took this for the reader scrolling up, so the next time it didn't move to its end again.
- **Now:** a small label, only as wide as its words. It lies in empty room at the end of the list, which is always there, so nothing moves. After scrolling up it lies over the messages, and clicks go through it.

## Read messages

- **Seen:** a message that was read in its conversation still counted as new under "Everything".
- **Cause:** each browser tab had its own memory of what was read, didn't hear of the others, and overwrote what they had stored. Conversations shown in "Windows" didn't count as read either.
- **Now:** tabs share what was read, at once, and none undoes another. A conversation in "Windows" counts as read, like one that is open.
- Questions stay under "To you" until they are answered or not needed, also when they were read.
