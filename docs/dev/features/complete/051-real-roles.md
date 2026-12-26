# 051: Roles that really work

**Status:** complete (EVRTWR-051-FEAT, 26 December 2026)

## Why

- A role is only a label today. Someone called "researcher" may behave like any other agent, and that deceives the user **[user]**.
- The user starts an agent in a console, names it Marina in EverTower and makes her a researcher. She must behave like one, and still be Marina after a restart **[user]**.

## The rules (also go into `AGENTS.md`)

1. **A role always comes with instructions the agent really has.** EverTower never shows a role as active without proof **[user]**.
2. **What EverTower knows won't work can't be done there.** The button is off, and the page says why and what to do instead, step by step **[user]**.
3. When EverTower can't tell, it counts as not working **[call]**.

## Person, role and session

| | What it is | Where it is kept |
|---|---|---|
| Person (Marina) | name, photo, character | EverTower |
| Role (researcher) | instructions and allowed tools | an agent file: the project's `.claude/agents/` or `~/.claude/agents/` |
| Session | what she remembers | Claude Code or pi |

- One agent file serves both Claude and pi. EverTower only reads these files **[call]**.
- **Worker** is the exception: a standard agent that follows the project's own rules. It needs no file, and the page says so **[call]**.
- Roles without a file, such as writer and reviewer today, stay in the list but can't be chosen: "No instructions yet. Create `~/.claude/agents/writer.md`."

## What happens when the user assigns a role

| The running agent | Result |
|---|---|
| pi, current add-on, all needed tools present | **Allowed.** Works from the next turn, without a restart |
| pi, older add-on | **Blocked.** Copy the new add-on, then `/reload` |
| pi, a tool the role needs is missing, such as web search | **Blocked.** Names the tool |
| Claude, started with the agent file of this role | **Allowed** |
| Claude, started without it or with another one | **Blocked.** Restart, or start a separate session |
| Claude, role worker, started without an agent file | **Allowed**, if the project has no such person yet |
| The session already belongs to someone | **Blocked.** Start a separate session |

The same check runs when the role of an existing person is changed. The server checks too, not only the page.

### What a blocked choice looks like

```
Name  [Marina R News]      Role  [researcher ▾]

⚠ This session can't become a researcher while it is running.
  Claude Code sets the role when a session starts.

  Keep its history
  1. Type /exit in its console.
  2. cd <folder>
     claude --resume <id> --agent researcher   [Copy]

  Or start fresh, without its history
     cd <folder>
     claude --agent researcher                 [Copy]

  This window continues by itself when the new session is open.
                                [Not now]  [Add to EverTower] (off)
```

**An agent that EverTower takes for someone else:** a Claude session started without `--agent` in ever-news counts as Sam. Each open session in his profile gets "This is someone else…", which opens the same instructions.

## Marina after a restart

- A pi person belongs to a **session**, no longer to a folder. Several pi people can work in one folder. Max stays linked to his folder, because he is in the settings file **[call]**.
- Her profile shows **How to start her again**, with the exact command to copy: `pi --session <id>` or `claude --resume <id>`, with its folder.
- The add-on asks for her role again when her session opens. Until it confirms, she shows **Role not active**, and messages to her are blocked with the reason, urgent ones too **[call]**.
- A new pi session in the same folder is a "New agent". The user chooses **Someone new**, or **Marina, starting fresh**. The second says that she won't remember earlier work.
- **Claude:** a new session with the same agent file in the same project is still the same person, as today. Her profile says when she started fresh **[call]**.

## How the role reaches pi

- EverTower sends the instructions and the allowed tools to the add-on, over the existing local connection.
- The add-on adds the instructions to every turn (`before_agent_start`) and switches the other tools off (`setActiveTools`). It keeps the role with the session.
- It reports which role is active and a fingerprint of the instructions. Only that counts as proof. When the file changes, EverTower sends it again.
- Tool names differ, for example `Glob` is `find` in pi. A fixed list translates them. A tool that isn't on the list counts as missing.
- A role without `Bash` gets no command line, because it could change files.

This changes the rule "read-only towards agents": applying a role is something EverTower does to an agent, only after the user clicks.

## Tested (26 December 2026, scratch sessions outside all projects)

| Test | Result |
|---|---|
| Claude: `--resume <id> --agent <name>` | keeps the history, applies the role and only its tools, and keeps it at the next plain `--resume` |
| Claude: an agent name that doesn't exist | refused, nothing starts |
| pi: role given in the middle of a session | works from the next turn, with the history; creating a file was not possible, searching the web was |
| pi: closed, then `pi --session <id>` | the role is there at once |
| pi: another add-on switching its tool on again | it does (`web_enable`), so every call is checked as well |

Not tested: when a Claude session in a console writes down its new agent after `--resume`. The page therefore says "at the latest after your first message there".

## Approaches

- **A. Block until the role is real (chosen by the user).** Sometimes needs a restart, but never deceives.
- **B. Send the instructions as a message.** Works at once for every tool, but the agent can forget them, and tool limits are not enforced.
- **C. Allow everything with a warning.** Least work, but a warning is easily missed.

## Steps, tests first

1. The four tests above.
2. Reading agent files; roles linked to them.
3. The check: allowed, or blocked with a reason and steps. One place, used by the page and the server.
4. The add-on: apply, confirm and restore a role.
5. pi people linked to sessions.
6. Page: add, change of role, "Role not active", "How to start again", "Someone else…".
7. Browser tests with the stand-ins, README, `AGENTS.md`.

## Also changed

- A Claude session started with an agent of nobody is nobody's, and appears as a new agent. Before, the project's worker got it, so a researcher in ever-news counted as Sam.
- An agent whose own name isn't in the list of roles can be added with that name as its role.
- "New role…" is gone from "Agent details": a role made there had no instructions. Roles are added under "Roles".
- A role that someone has can't be renamed: its name leads to its instructions.
- When an agent file is deleted or becomes unusable, a pi session keeps the limits it has, and shows "Role not active".
- In pi, a role with `disallowedTools` is blocked. Other tools could do the same, so it has to name the allowed ones.

- Someone in Claude Code gets another role by following the steps, and then being chosen under "Who is it?". They keep their history, and get the role the session was started with.
- Someone offline whose role isn't real can't be woken. Without its agent file, Claude Code continues a session as a standard agent with all tools (tested), so the file has to be there even when the session was started with the agent.
- The add-on saves the usual tools together with the role. pi keeps the limited ones switched on after `/reload` and reopening, so they would otherwise never come back (tested).
- An agent file that can't be read is named in the warnings, and doesn't hide the others.

## Not included

- Starting agents from the page: 053, Claude only at first.
- GitHub Copilot: 054. The user starts it, and EverTower connects. The same rules apply: no role until it is proven to work there.
- Writing or changing agent files from the page.
