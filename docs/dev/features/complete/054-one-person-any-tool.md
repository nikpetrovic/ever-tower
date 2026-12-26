# 054: The same person in Claude Code and in pi

**Status:** complete (EVRTWR-054-FEAT, 26 December 2026)

## Why

The user wants to reuse people as much as possible. Marina may work in Claude Code first and in pi later, and stays Marina. Today someone is tied to the tool they were added with. In pi, Marina would have to be added as someone new, without her messages. Roles rarely change, so this isn't about changing them.

## What the user sees

1. Close Marina's session in Claude Code.
2. Start `pi` in the same project. It appears as a new agent.
3. Open it, and choose **Marina** under "Who is it?".

```
┌ Agent details ───────────────────────────────┐
│ Works in   pi                                │
│ Who is it? [Marina R News, until now in      │
│             Claude Code ▾]                   │
│ Comes along:   name, photo, character, role, │
│                messages and conversations    │
│ Stays behind:  what she remembers from       │
│                Claude Code                   │
│ May use: Read, Grep, WebSearch               │
│ Instructions: …                              │
│              [Not now]  [Continue as Marina] │
└──────────────────────────────────────────────┘
```

Back to Claude Code works the same way. Her profile lists the last session of each tool, each with the command that continues it. Continuing an old session brings back what she knew there, but not what happened in the other tool since.

## Rules

- **Only what works can be chosen** (051). If pi lacks a tool her role needs, or has the old add-on, the button is off and the page says what to do.
- **In pi the user approves the instructions** they see, as in 053. In Claude Code the session has to be started with her agent, for example `claude --agent researcher`; the page gives the command.
- **Her role stays the same.** A session in Claude Code that was started with another agent can't become Marina by a move. Changing her role keeps its own steps from 051.
- **Only when she has no open session.** Otherwise the page says which one to close.
- **Nothing is lost:** all her earlier sessions stay hers.
- **The memory is not copied.** The tools can't read each other's sessions. The page suggests asking her for a short handover note in the project before closing. EverTower doesn't write or send it by itself.

## How it works

- **A session belongs to a person, and has a tool.** A person's own tool only says where their new sessions are expected, and is kept in `homes` after a move. `added_sessions` holds sessions of both tools, and what is written there comes before all other rules (agent, folder).
- **At a move** all sessions that are hers until then are written down, together with the new one. While she works in pi, a new Claude session with her agent is a new agent, and the user says who it is.
- Reading messages, status, role check, sending and waking go by the tool of the session, not of the person. Someone asleep in Claude Code can be woken; someone asleep in pi can't, as today. Someone who works in pi now is never woken in their old Claude session.
- Existing databases keep working: without a move, today's rules apply unchanged.

## Not included

- Copying the memory, or an automatic handover note.
- Moving to another project.
- Starting the session from the page: 055 (Employ).
- GitHub Copilot: 056. It can use the same idea once it is connected.

## Decisions

- **[call]** People from the settings file, such as Sam, can move too, with their role from there.
- **[call]** The old session isn't closed by EverTower. The user closes it.

- **[call]** Everyone of the project is listed under "Who is it?", also when their session is still open. They can't be chosen then, and the window says what to close.
- **[call]** Someone from a project in Claude Code keeps their place there: the liaison's notes still reach a worker who moved to pi.
- **[call]** An agent named in the settings file is the person's role in pi too.

- **[call]** After a move, someone new can get the same agent. If the first person then comes back, everyone keeps the sessions they had, and a new session with that agent is nobody's until the user says who it is.
- **Limit:** while the first person works in pi and someone else has the same agent, new Claude sessions with that agent are the other person's, so the first one can't be chosen for them. To come back, the first one continues in their old Claude session, or the other person is removed for a moment.
- The command for the old Claude session applies the person's current role. When that isn't possible, for example because the role's file is gone, the profile says so instead of showing a command.
- **[call]** Sessions of a removed person are nobody's, also in a folder that belongs to someone else in pi.

## Tests

- Unit and server: a move in both directions, messages from before and after under one name, a new session with her agent, a blocked move for every reason, a database from before 054.
- Browser: Marina from Claude Code to pi and back, with the stand-ins.
- Once for real (26 December 2026), in scratch sessions outside all projects: a Claude session, the move to a real pi session with the role applied, a message there, and the old Claude session resumed. All messages were hers. In pi she didn't know what she had been told in Claude Code.

## Approaches

| | For | Against |
|---|---|---|
| **A session has the tool (chosen)** | one person, all messages, works for Copilot later | touches every place that asks for a person's tool, about ten |
| Change the tool of the person | small | her older sessions and messages would no longer be hers |
| Two linked people | nothing changes for either | shown twice, and every list has to join them again |
