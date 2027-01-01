# 147: See that an agent works on your question

**Status:** complete (EVRTWR-147-ENH, 1 January 2027)

After "Ask" (144), the page showed the question and then nothing until the answer came. The user couldn't see that the agent was busy with it **[user]**.

A line below the message now says what happens, live (`src/web/Pending.tsx`):

| The line | When |
|---|---|
| is on its way | EverTower is sending it |
| is busy and reads it after the current step | The agent works, but hasn't read it yet |
| **is working on your question** | The agent has read it and works |
| waits for you in the console | The agent needs an approval there |
| hasn't read it yet, or has read it but isn't working on it now | Nothing moves |
| isn't running at the moment | No session is open |

- Green with moving dots only while something moves. At the end, it says how long ago the user wrote.
- It is below questions about a result and below answers in a task, and goes away when the answer comes.
- Conversations already have their own line at the bottom (059).

**Limit:** EverTower knows that an agent works and has read the message, not what it is thinking about. With several things to do, it may be working on another one.
