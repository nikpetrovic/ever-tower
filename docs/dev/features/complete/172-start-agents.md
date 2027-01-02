# 172: Start and restart agents from EverTower

**Status:** complete (EVRTWR-172-FEAT, 2 January 2027). Asked for by the user: an agent started with "New candidate" had to be started again in a terminal.

- **Start**, in the profile of someone who is offline: continues their last session in the background, like a message to them does (044), but without a message.
- **Restart**, when one session is open and idle: after a second click, EverTower closes it and continues the same session in the background. Needed when a role file or the setup has changed. A session from a terminal window continues in the background too.
- **Never closed:** a session that works, waits for the user, runs a command or has an active helper (the rules of 142), and one that couldn't be started again, because its folder is gone, its role is lost, or a candidate would lose its limits.
- **Only Claude Code.** pi and Copilot run only in a terminal window, so the profile shows their command as before.

Code: `src/server/startRoutes.ts`, `src/web/StartAgent.tsx`.
