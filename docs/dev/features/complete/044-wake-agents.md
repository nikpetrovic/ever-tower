# 044: Wake an offline agent with a tag

**Status:** complete (EVRTWR-044-FEAT, 25 December 2026)

- A tag or an answer to an offline agent wakes them, then delivers the message **[user]**. `@all` and messages without a tag wake nobody, and neither does removing a message.
- **Which session:** the one they last talked in. The page names it and says when it was last used, before anything is sent.
- **How:** `claude respawn <id>` for a session in Claude Code's background list, otherwise `claude --bg --resume <session id>` in its folder. Both continue the same conversation. The list is checked first, so a session that is open is never started twice.
- **Rights:** none are added. Approvals still happen in the agent's console: `claude attach <id>` in their profile.
- **Urgent:** an offline agent is only offered when they are tagged; there is nothing to interrupt otherwise **[call]**.
- **When it fails:** after 30 seconds, or with Claude Code's own reason, the message is marked "Not sent".
- **pi:** can't be woken; the user starts it.

**Tested with real throwaway sessions** in a folder outside all projects, with EverTower stopped: both ways opened within about a second and kept the conversation, and the message arrived unchanged.
