# 078: A fresh clone shows people who don't exist there

**Status:** done (EVRTWR-078-FIX), approved by the user on 30 December 2026

**Cause:** `ever-tower.config.json`, with the user's own projects and people, was part of the repo. EverTower also refused to start without projects and people.

- The settings file is no longer in the repo, and git ignores it. It is optional: without it, the defaults in `src/server/config.ts` apply, with no projects and nobody. A file only needs what differs from them.
- A settings file named on the command line has to exist, and is used exactly as it is. The tests do that, so they never read the real folders of pi or Copilot.
- As long as there is nobody, the page says how to begin and lists the agent sessions that are open on that computer (Claude Code, and pi and Copilot with their add-on). One click connects one of them.
- Groups without anybody in them aren't shown. Otherwise a computer that had started the old version would still show "ever-admin team".
- Updating removes an unchanged settings file. Whoever wants to keep its people copies it first; the guide says so.

Connecting sessions that run on *another* computer is not part of this: EverTower only listens on its own computer.
