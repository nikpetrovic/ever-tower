# 023: Add running agents, and free roles

**Status:** complete (EVRTWR-023-FEAT, 25 December 2026)

## Why

- EverTower shows only the people in its settings file. The user wants to see other running agents too, and add them when needed **[user]**.
- Not every project has a worker and a liaison, for example ever-tower. Projects that aren't about code may need other roles and another organisation **[user]**.

## What the user sees

```
PEOPLE
 Alex W Admin      Working
 …
ALSO RUNNING (1)
 ○ Project goal from document files
   ever-tower · Working             [Add]
```

- **Also running:** every open Claude Code session whose project isn't in EverTower, and pi sessions with the add-on. Name, folder and status only: no messages are read before the user adds it.
- **Add:** a small dialog with a suggested name, a role, and a photo. After "Add" the agent has a lane, a status and its closing replies, and gets messages. No restart.
- **Notice:** a button such as "1 new agent" at the top, in every view, until the user has looked at that agent **[user]**. It opens "Agent details" with a name and a matching photo already chosen **[user]**.
- **Remove:** in the person's profile. Messages that are already saved stay, and come back when the person is added again.

## Projects and roles

- A project is a folder with **one or more participants**. No role is required.
- **Role** is free text, such as worker, liaison, researcher, writer or reviewer. The known ones are suggested.
- **Who is who:** each participant is recognised by the agent its session was started with (`claude --agent <name>`). One participant per project in the settings file may be "everyone else", which is what a worker is today. Someone added on the page without an agent gets only sessions without one, so that others in the project can be added later **[call]**.
- An added project is its folder and its worktrees, not other projects below it **[call]**.
- Notes in a liaison inbox are read only in projects that have a liaison. ever-admin and ever-news keep working exactly as now.
- **Look:** the coloured line at the left edge stays the mark of a worker. Other roles look like a liaison **[call]**.
- **Photos:** a choice of portraits; the user's own can be set afterwards in the profile. Technical roles are offered men, liaisons women, and others both (changed in 037); name and photo must match **[user]**. For new roles the user decides.

## Where it is kept

In EverTower's own database, next to changed names and photos. People in `ever-tower.config.json` stay there. Nothing is written into the projects or into Claude Code's folders.

## Steps, tests first

1. Projects with any participants and roles; the settings file accepts them.
2. People saved in the database, and used without a restart.
3. The list of other running agents.
4. Page: "Also running", the dialog, and removing.
5. Browser test, README, and a last check with ever-tower itself as the first added project.

## Not included

- Starting or stopping agents.
- Two people for the same kind of session in one project: several open sessions of one participant share a lane, as today.
