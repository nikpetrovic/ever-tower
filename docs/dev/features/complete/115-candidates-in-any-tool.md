# 115: Candidates in any tool

**Status:** done (EVRTWR-115-FEAT), in two parts: pi, then GitHub Copilot

## What the user wants

- "+ New candidate" was missing on another computer, without a word about why.
- "I don't want to depend only on one provider, like Claude Code. Pi to be supported is a must."

Today only Claude Code can start candidates, and the button is hidden until EverTower knows a project from Claude Code or the settings file.

## Decision to make: who starts pi

The first version of this plan let EverTower start pi without a terminal. That works (tested on 31 December 2026 with pi 1.11.0), but pi then goes on when EverTower is stopped, nobody sees it, it never asks before it acts, and it can cost money. The user pointed this out and prefers to start pi in a terminal.

**So EverTower starts no hidden pi or Copilot processes.** The user starts them in a terminal, sees them there, and ends them there.

## How it will work

1. **+ New candidate** is always in the menu.
2. The window asks for the tool: Claude Code, pi or Copilot. One that can't be used says why, and what to do.
3. **Claude Code:** as today, and also in any folder, with the folder chooser.
4. **pi:** the window shows the command to start it in the project, and waits. As soon as the session appears, the user chooses it, with role, name and photo. A pi session that is already open can be chosen too.
5. EverTower then limits this session to reading, through its add-on. The add-on keeps the limit in the session, also while EverTower is stopped.
6. Talk, assignment and **Employ…** as today. The add-on then applies the role and its tools in the same session, so the conversation stays.
7. This also counts for successors, coordinators and auditors.

- The limit comes from the add-on. In a session without it, nobody can become a candidate; the window gives the command `npm run setup`.
- Before the user makes it a candidate, a pi session can do everything, as always. The window says so.
- "Don't employ" removes the conversation from EverTower, and says that pi is still open in its terminal. The session then gets all its tools back, so this waits while the agent is working.
- Closing the terminal ends the agent. The profile gives the command to continue the session.

## GitHub Copilot

It is started in a terminal too, so its permission questions stay there. Its tools are fixed when it starts: a candidate starts with reading tools only, and the window gives the command to continue the same session with the role once employed. Tested on 31 December 2026 with a real session: the conversation stays, the role is followed, and other folders can be read with `--add-dir`.

- The add-on tells which tools the session really has. Only a session with nothing but reading tools can become a candidate's. The user has to run `npm run setup` once more for this version of the add-on.
- While a session opens, Copilot reports an empty list for about a second and a half, also when it can do everything. That counts as "not known yet".
- If a candidate's session is opened with more tools, nothing is sent to it until the user employs them or limits it again.
- "Employ" waits until the same session is open with the whole role. A role that only reads, such as a coordinator, needs no second start.
- In Copilot, the instructions aren't approved in EverTower: Copilot reads the file itself.

## Agents in Claude Code that run in the background

They go on when EverTower is stopped, today already. The page says so where they are started. The profile shows how to end them.

## Tested for part 1

With pi 1.11.0 in a terminal, in a throwaway folder: limited to reading by the add-on, it couldn't create a file. After closing and opening the session again, the limit was still there. With the full role, it remembered the conversation, followed the role and wrote a file.

A shared liaison stays in Claude Code, because it has to write to other agents.

## Steps

1. The button, the folder, the choice of the tool, and pi.
2. Copilot, after the test.

## Not included

- Starting pi or Copilot from EverTower, and waking them.
- Messages between agents in pi or Copilot. They have no tool for it today. It needs its own plan.
