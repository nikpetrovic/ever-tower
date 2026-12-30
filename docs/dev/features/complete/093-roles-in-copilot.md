# Real roles in GitHub Copilot

**Status:** done (EVRTWR-093-FEAT, approved on 30 December 2026)

## Goal

Agents in GitHub Copilot can have every role, not only worker. This matters most on computers that have only Copilot. The rule stays: a role is real, never just a label.

## What the test showed

Tested on 30 December 2026 with Copilot 1.0.129, in empty folders with separate settings.

| Question | Result |
|---|---|
| Does `copilot --agent <role>` keep the limits? | Yes. With only "read" and "search", it had no tool to write a file, even with `--allow-all-tools`. |
| Also when the session is continued without `--agent`? | Yes. |
| Do EverTower's role files work as they are, through links? | Yes, for reviewer and writer. The others weren't tried. |
| Can EverTower see which role a session has? | Yes. The session's `events.jsonl` has a `subagent.selected` entry with the name and the tools. |
| What if the role file is gone when the session continues? | **Copilot gives it every tool**, with only a warning. |

Copilot always adds the tools `skill` and `sql`, which a role doesn't name.

## What changes

1. `npm run setup` also adds links in `~/.copilot/agents`, to the roles that come with EverTower and to the user's own. As for Claude Code, it never replaces anything that is there. The user runs it.
2. The add-on asks Copilot which role is active, with its file and its tools. The role counts only when both are exactly those of the file EverTower expects.
3. If it doesn't match, the window shows the command to start or continue the session with the role.
4. If the role is switched off or its file is gone, EverTower shows a problem with the role and sends that agent nothing, as it does in Claude Code.
5. The roles window shows Copilot as ready, or "needs the setup once".

## Not included

- Starting Copilot agents from EverTower. The user starts them in a terminal.

## Found out before building

- **Changing the role with `/agent`** is seen at once, because the add-on asks Copilot itself (`agent.getCurrent`). So is a session that was continued without its role file.
- **`sql`** works on a small database of the session. Copilot blocks `ATTACH` and `VACUUM INTO`, so it can't write files. **`skill`** only loads instructions.
- **A link to a folder is enough.**
- **Same name:** Copilot prefers the user's file to the project's, unlike Claude Code. EverTower therefore compares the file itself, not the name.
- **Project roles:** Copilot also reads `.claude/agents` of a project.
- **Giving a role to an existing session:** `copilot --resume <id> --agent <role>` keeps the history.

## What doesn't work in Copilot

- **Liaison:** there is no way to message other agents.
- **Web search:** a researcher can open pages, but has no search engine. The roles window says so.
- **"disallowedTools", tools with patterns, and "Edit" without "Write":** Copilot ignores or widens these limits, so EverTower refuses such roles there.
