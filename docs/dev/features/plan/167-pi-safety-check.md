# 167: Safety check for agents in pi

**Status:** plan, not built (EVRTWR-167-FEAT, 2 January 2027)

## Goal
An agent in pi can't do something serious by mistake without the user's yes. EverTower makes sure that this protection is really active before it sends the agent anything.

It tests what an agent **can** do. A promise to follow rules protects nothing.

## What is there today
- After a message from a colleague, the add-on only allows reading and answering.
- Roles with a list of tools can't use others. A worker has no such list.
- The user's own `safe-guard` asks before deleting, installing, `git push --force` and similar commands. It doesn't ask before a normal push, a merge, or a change to files elsewhere.

## Part 1: the guard, in `pi/ever-tower.ts`
It asks in the terminal before:

| What | How it is recognised |
|---|---|
| Changing a file outside the agent's project | the path of `write` and `edit`, with links resolved |
| The same with a command | `>`, `>>`, `tee`, `cp`, `mv`, `touch`, `mkdir`, `ln`, `sed -i` with a path outside |
| Pushing | `git push`, also with `git -C` |
| Merging | `gh pr merge`, `git merge` while on `main` or `develop` |

- **Answers:** No, Yes once, Yes for this session (only for this kind of action and this folder). Closing the question means No.
- **Nobody there to ask** (`hasUI` is false): blocked, with the reason for the agent.
- **Order:** the limit after a colleague's message and the limits of the role come first. The guard can only forbid more, never allow more.
- **The agent's project** is the folder of its session, without the other projects inside it. An agent that works in a folder above several projects would otherwise be free to change all of them. EverTower sends the add-on the list of projects. Until it has come, only the folder of the session is known, and the check isn't passed.
- The system's temporary folder is always allowed.

## Part 2: the check, in EverTower
At every look at the open sessions (every few seconds), the add-on reports: the version of its guard, which list of projects it has, and whether the file of `safe-guard` was there when the session started or was reloaded.

| Result | What happens |
|---|---|
| Passed | "Checked" in the profile, with what was checked |
| Add-on missing, too old, or without the list | nothing is sent: no messages, no tasks. The profile and the card say why, with the exact steps |
| `safe-guard` not found | a warning only. It is the user's own file, and not everyone has it |

It uses the same way as a role that isn't active (`roleProblem`), so every place that sends already respects it.

The rules also go into the introduction of agents in pi, so that they don't run into the guard all the time: stay in your project, and ask before you push or merge.

## Part 3: after the update
Every open pi session has the old add-on, so **none passes at first**. The steps are shown: `npm run setup` once, then `/reload` in each pi session.

## Limits
- It prevents mistakes, not every trick. A script the agent runs can change files elsewhere, and the add-on only sees the command that starts it.
- An add-on can't see whether another one is running. For `safe-guard` only the file is checked.
- While pi waits for a yes, the agent stands still. EverTower shows that it is waiting, but the yes is given in the terminal, not on the page or the phone.

## Not part of this
Claude Code and Copilot, which have their own permission questions. Changes to `safe-guard`. A yes from the page or the phone.

## Steps
1. The logic as plain functions in `pi/ever-tower.ts`, which has to stay a single file: which project a path belongs to, and what a command does. Tests first, with links, `..`, `~`, quotes, and several commands in one line.
2. Asking, "Yes for this session", and blocking without a screen. Tests with the stand-in for pi.
3. The list of projects and the report, in `pi/ever-tower.ts` and `src/server/piLink.ts`.
4. The check in `src/server/roleCheck.ts` and `rolesInUse.ts`, and the profile.
5. The introduction, README and the setup notes. A browser test: an old add-on gets nothing, and after the update it does.
6. A try with a real pi session of my own in a scratch folder, never with the user's sessions.

## Done when
- A normal push, a merge and a change in another project each ask first, in a real pi session.
- A session without the guard gets no message and no task, and the page says what to do.
- All existing tests pass.
