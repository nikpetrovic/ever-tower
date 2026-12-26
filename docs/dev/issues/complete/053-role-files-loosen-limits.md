# 053: Role files can't loosen limits unnoticed

**Status:** complete (EVRTWR-053-FIX, 26 December 2026)

A security check of 051 found two ways for an agent in pi to get more tools than the user thinks. In pi, EverTower's add-on is what enforces the limits.

## Limits that were missed

`tools : Read`, `"tools": Read` or `Tools: Read` counted as no limit, while the role was shown as active.

- The settings of a role file are read with a YAML parser (`yaml`, no dependencies of its own).
- What can't be understood for sure blocks the role, in Claude Code too, and the page names the line. This covers other spellings (`Tools`, `allowed-tools`), letters that only look like plain ones, anything that isn't a list, an empty `disallowedTools`, and broken YAML.
- Descriptions often have a colon without quotes, which YAML doesn't allow. Such lines are quoted before reading. Lines with limits never are.
- A file that is written oddly, can't be opened or has no name still counts, and blocks the role. Before, a looser file with the same name from the user's own folder silently took its place.
- Checked with the user's real files: all 38 are read, none is unclear.

## Files that changed unnoticed

A changed file was applied within seconds. Another agent in the project could give someone more tools, or put a file of the project before the user's own.

- EverTower saves the version of the file the user approved, for each person: when they are added, or by **Use this version** after another role was chosen, or by **Use the new version**.
- Until then the agent keeps the approved version, also after a restart. It still gets messages, because its role is real.
- The profile shows the file, the tools that came and went, and the changed lines. The people list says "Role file changed".
- The click approves exactly the version that was shown. If the file changed again meanwhile, nothing happens and the page says so.
- "Agent details" shows the file, the tools and the instructions before someone is added. In pi, adding approves exactly what is shown: when the file changes while the window is open, the button is off until the user has looked at the new version.
- Someone who had a role before this version has to be approved once.
- When the file is gone or unclear, the role isn't active, as in 051. The session keeps its limits.

## Limits of this

- In Claude Code, Claude itself reads the file at each start. EverTower can't hold back a change there.
- An agent with a command line runs as the user. It could change EverTower's own data or press the button through the local address. This protects against changed files, not against an agent that attacks EverTower.
