# 034: Remove a message

**Status:** complete (EVRTWR-034-FEAT, 25 December 2026)

- **Your own messages** have "Remove" in the list, the lanes and "To you". The message disappears from the history, and every agent who got it is told to ignore it if they haven't started on it, or to finish it if they have **[user]**. They also pass this on to agents they have told about it **[call]**.
- **Messages from agents** have "Remove" in "To you" **[user]**. They are only hidden here, and nobody is told **[call]**.
- It asks once before it removes, and says who will be told. It can't be undone **[call]**.
- The note goes to the session that got the message, never to another one. An agent that isn't running isn't told. The note itself isn't shown, unless it could not be delivered.
- A question whose answer is removed is open again, unless its agent had already finished a turn after reading the answer **[call]**. In pi it stays answered, because pi records the answer as typed by the user.
- A message that is still being sent can't be removed until the result is known.
- Nothing is deleted from the agents' own sessions. EverTower keeps the removed text in its private database, to recognise the copies there.
