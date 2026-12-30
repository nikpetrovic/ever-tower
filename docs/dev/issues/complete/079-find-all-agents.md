# 079: pi and Copilot agents aren't found on a new computer

**Status:** done (EVRTWR-079-FIX), reported and approved by the user on 30 December 2026

**Causes**
- Claude Code, pi and Copilot were asked together. When one failed, for example because Claude Code isn't installed, nobody was found in any of them.
- pi and Copilot only show their open sessions through EverTower's add-on. Nothing on the page said so.
- The page didn't say where it looks, and other folders could only be set in a file.

**What it does now**
- Every tool is asked on its own. What was known of a tool stays while it doesn't answer. Nobody counts as lost in the meantime.
- "Agents on this computer" (on the welcome page and under Settings) shows for each tool the folder, what was found and what is missing: not installed, no add-on, an old add-on, or running but not answering.
- "Change folder" checks that the folder belongs to that tool, writes it into `ever-tower.config.json`, and restarts EverTower. The usual variables count by default: `CLAUDE_CONFIG_DIR`, `PI_CODING_AGENT_DIR`, `COPILOT_HOME`.
- Only folders that nobody else on the computer can change are accepted, with their settings, agents and extensions: EverTower has no password, and agents run what is in there as the user (EVRTWR-080-FIX, found by a security review).
- `npm run setup` copies the add-ons for pi and Copilot. The user runs it; the page never writes into another tool's folder.
- To tell that pi or Copilot is running without the add-on, EverTower looks at the names of running programs. Nothing of that is kept or sent.
- `npm start` builds the page when it is missing or older than the code. `npm run dev` starts the server and the page with live reload. `npm run dev:page` is the page alone, beside a running EverTower.
- `npm start` and `npm run dev` run the server as a second process, so that it can be restarted from the page. Started directly with `node src/server/main.ts`, the page asks the user to restart instead.
- The logo in the installation guide leads back to EverTower.

Copilot inside VS Code can't be connected: add-ons only work in the `copilot` program in a terminal.
