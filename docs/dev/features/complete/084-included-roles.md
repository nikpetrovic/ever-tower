# 084: Roles that come with EverTower, and own ones in a folder

**Status:** done (EVRTWR-084-FEAT), approved by the user on 30 December 2026, including the links in `~/.claude/agents`

- `roles/` has instructions for liaison, researcher, writer and reviewer. They are named `tower-…`, so that they never compete with a file the user has. A file in a project comes first, then the user's, then these.
- Own roles are written under Roles, or put into the folder as a file. The folder is `rolesDir`, by default `~/.ever-tower/roles`, and can be chosen by clicking. EverTower never overwrites a file there.
- `npm run setup` links both folders into `~/.claude/agents`. It can run again at any time: what is there stays, and only EverTower's own add-ons are updated. Something else in the place of a link is left alone, and so is a link to another EverTower.
- Without the link, Claude Code can't have these roles, and EverTower says so. pi doesn't need it.
- Two files with the same name in `~/.claude/agents` and the own folder: nobody gets the role until one is renamed, because it isn't certain which one Claude Code takes.

**Why links:** tried with real Claude Code on 30 December 2026. With `--plugin-dir`, a session continued by a plain `claude --resume` loses the role and its limits, although its file still names the role. With a linked folder it keeps them.
