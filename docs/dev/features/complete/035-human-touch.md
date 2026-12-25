# 035: Agents know who they are, and react like colleagues

**Status:** complete (EVRTWR-035-FEAT, 25 December 2026)

- **Introduction [user]:** below the first message to a session, EverTower adds who the agent is, its character, its colleagues, and how to react to small talk. Nothing is sent when an agent is added, only together with a message from the user **[call]**.
- It is added again in a new session, after a change to the team or the agent's character, when it didn't arrive, and once a day, because long sessions forget **[call]**. Never to an urgent message or a note about a removed one.
- The page never shows the introduction. It is saved with the message, to recognise the copy its agent received.
- **Characters [user]:** in `ever-tower.config.json` for Alex, Robin, Nora, Sam and Max. Everyone else gets a ready-made one. All can be changed in the profile.
- **Reactions:** an answer of one to five emoji is shown under the last message its session had read, and not as a message of its own. If that message is removed, it is shown on its own.
- **Work stays serious:** the introduction says that it changes no task or rule, that reactions need no tools, and that agents don't start small talk with each other.
- **Who gets it:** when a message says "everyone" but tags only some agents, the panel says who gets it and points to `@all`.
