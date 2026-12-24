# ever-tower

A local "control tower" for AI coding agents: one live view of which agents are running and what they say to each other.

**Status:** kickoff. Nothing is built yet. Technology and plan are decided in this project. Start with [`docs/dev/architecture/plan/001-ever-tower-kickoff.md`](docs/dev/architecture/plan/001-ever-tower-kickoff.md).

## Goal

- See every agent session in one place: Claude Code sessions on this machine (interactive and background), their subagents, Claude Code cloud sessions, and other agents such as pi.
- Watch their communication live: messages between sessions (for example `ever-admin-liaison` ↔ `ever-news-liaison`), parent agent ↔ subagent hand-offs, and each agent's status (working, idle, waiting for the user).
- Read-only first. Controls (send a message, stop a session) only later, if wanted.

## Projects it will watch first

| Project | Path | Agents |
|---|---|---|
| ever-admin | `../ever-admin` | working session, `ever-admin-liaison`, worktree subagents |
| ever-news | `../ever-news` | working session, `ever-news-liaison` |
