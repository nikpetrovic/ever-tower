# 014: A status for every agent in the lanes

**Status:** complete (EVRTWR-014-ENH, 25 December 2026)

The middle row at the top of a lane was empty unless the agent was working. Now it always shows a status and the name of the session **[user]**.

| Status | Colour | Meaning |
|---|---|---|
| Working | green, pulsing | busy right now |
| Waiting for you | orange | needs the user in its console, for example for a permission |
| Waiting | blue | has stopped until someone writes to it, as a liaison does between messages |
| Idle | grey | open, nothing to do |
| Offline | outline | no open session |

"Waiting" is new **[call]**. Claude Code reports a liaison between messages as "blocked", and EverTower used to call that "Waiting for you", which was wrong most of the time. Claude Code reports the same when a background agent ends with a question, so "Waiting" doesn't say for whom. Questions for the user are in the "To you" panel. The dots on the photos and the profile use the same statuses.
