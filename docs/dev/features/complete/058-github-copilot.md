# 058: Connect GitHub Copilot

**Status:** done (EVRTWR-058-FEAT, 26 December 2026), in the simpler version the user approved

Marks: **[user]** was said by the user, **[call]** is my choice, **[docs]** is from GitHub's documentation or SDK files, **[test]** must be proven with real Copilot first.

## Why

- The user wants to share EverTower with different agents: Claude Code, pi, GitHub Copilot and OpenAI **[user]**.
- They start Copilot themselves, in a console window. EverTower only connects **[user]**.
- A role must really work, and what doesn't work can't be chosen **[user]**.
- The same person can move to another tool, such as Marina from Claude Code to Copilot **[user]**.

## What the user gets

1. They start `copilot` in a project. It appears in EverTower as a new agent, like pi.
2. They add it as someone new, or as someone they already have.
3. They write to it from EverTower and see its closing replies, and whether it is working, idle or waiting for them.
4. The profile shows the command to continue the session later.

## What is known

| | |
|---|---|
| Installed here | Copilot 0.0.394, from January 2026. The current version is 1.0.129. The installed one lists no option for add-ons |
| Add-ons ("extensions") | `~/.copilot/extensions/<name>/extension.mjs`, plain JavaScript, a separate process for each session **[docs]** |
| Switching them on | `copilot --experimental`, or `/experimental on` in a session. GitHub says they are experimental and may change **[docs]** |
| Sending | `session.send`, either queued or immediately. Without a given source it counts as the user's message **[docs]** |
| Status | events for idle, for a permission request and for a question **[docs]** |
| Limits | an add-on can refuse a tool before it runs (`onPreToolUse`) **[docs]** |
| Instructions | an add-on can add text to each message that the agent sees (`onUserPromptSubmitted`) **[docs]** |
| History | `~/.copilot/session-state/<id>/events.jsonl` **[docs]** |
| `/clear` | starts a new session and reloads the add-on **[docs]** |

VS Code uses `~/.copilot` too: one of its processes has a session open there right now. This plan is only about Copilot in a console **[call]**.

## Step 0: test with real Copilot

In an empty folder outside all projects, with the current version in the scratch folder and its own settings folder. The user's installed Copilot and `~/.copilot` stay as they are. It uses a few requests of the user's Copilot plan. If the separate copy isn't signed in, the user signs in there once.

| Question | If the answer is no |
|---|---|
| Does the add-on start in a normal session, and does it know session ID, folder and status? | stop, and ask the user again |
| Does a message arrive exactly as written, once, also while Copilot is busy? | stop, and ask the user again |
| Can a closing reply be told apart from remarks in between and from helper agents? | show only what is certain |
| Does `--resume <id>` keep the ID and load the add-on? | no command in the profile |
| Do the role's instructions reach every message, typed or sent, also after a restart and after Copilot has shortened its history? | no roles in Copilot |
| Is a forbidden tool really refused: for helper agents, for connected services, with "allow all" on, and after the add-on was reloaded? | no roles in Copilot |
| What happens to a limited session when the add-on crashes? | see "Limits" |
| Does VS Code load the add-on as well? | the add-on stays silent there |

### Results (26 December 2026, Copilot 1.0.129, a separate copy and settings folder)

| Question | Result |
|---|---|
| Add-on in a normal session | works. Copilot asks once before it runs an add-on; "always allow" is possible |
| Messages | exactly as written, once each. The ID from sending is also in the session file, so "Read" is exact |
| While busy | a normal message waits; an urgent one goes in after the current step. It moves a running command to the background |
| Status | `isProcessing` can be false while work continues in the background, so `activity.hasActiveWork` is used. A permission request and a question (`elicitation.requested`) are both visible |
| Closing reply | has `phase: "final_answer"`. Helper agents have an `agentId`. The final text can be empty; then it isn't shown |
| `--resume <id>` | same ID, add-on loaded |
| `/clear` | new ID, add-on starts again |
| Instructions | reached typed and sent messages, helper agents, and messages after `/compact` |
| Limits, with "Allow All" on | held for file changes, commands, helper agents and the connected GitHub service |
| **Add-on crashed** | **the limits were gone, and Copilot didn't say so** |
| **Guard hook, without the add-on** | held, also for a helper agent, and blocked when the guard itself was broken |
| **Web search** | **Copilot has no such tool here**, only fetching a page |
| Tool names | depend on the model: files are changed with `create`, `edit` or `apply_patch`. So only allowed tools are listed |
| VS Code | not tested, because that would need the user's own `~/.copilot` |

### The simpler version (approved by the user)

The first draft had a second step with roles, and a guard script as a second lock. The user found that too much configuration **[user]**. So:

1. **Copilot agents are workers only.** There are no limits that could be lost. Any other role is blocked, and the page says why.
2. **One setup command**, run by the user: `npm run setup:copilot`. It updates Copilot, copies the add-on into `~/.copilot/extensions/` and switches add-ons on. EverTower itself never writes there.
3. **Copilot asks once about the add-on.** The user allows it for the `eversoft` folder, not for every folder.

## What is built

- **Add-on:** `copilot/ever-tower/extension.mjs`. It works like the one for pi: a socket file in `~/.ever-tower/copilot/`, a folder only the user can open. No network. It answers `status` and `message`, and refuses messages for another session.
- **Reading:** closing replies from `events.jsonl`, read-only, and only from sessions the user has given to someone. Secrets are masked as for the others.
- **Status:** Working, Idle, and Waiting for you when Copilot asks for a permission or an answer. Without the add-on: Offline.
- **Sending:** normal messages wait until Copilot is finished. Urgent ones go in at once, after the user confirms.
- **Permissions:** EverTower never answers a permission request and never changes Copilot's permission mode. That happens in the console **[call]**.
- **People:** a person can have sessions in three tools. The places that now choose between "pi" and "Claude Code" get a third one, so that moving works in every direction.
- **Roles:** only worker, because it needs no instructions. For any other role the page says why it isn't possible in Copilot, and the button is off.
- **Old version or no add-on:** EverTower can't see such a session. The help on the page and the README say what to do.

## Limits

- Add-ons are experimental. A Copilot update can break the connection. EverTower then shows Offline.
- If the add-on stops, the agent shows as Offline until Copilot is restarted.
- Copilot can't be started, woken or employed from EverTower. Candidates stay in Claude Code.
- Copilot in VS Code and on github.com is not included.

## What the user does once

1. In EverTower's folder: `npm run setup:copilot`.
2. Start `copilot` in a project. When it asks about the add-on, choose "always allow" for the folder above.

## Tests

Tests first. A stand-in for Copilot, like the one for pi: status, sending twice, busy, another session, a stale file, a broken answer, `/clear`. Reading events, helper agents and damaged lines. People moving between all three tools. Every role but worker is refused. The setup command: first time, again, and without Homebrew. One browser test from a new Copilot session to the first answer. A last check with real Copilot.

## Learned while building

- Copilot saves the ID that comes with a message (`clientTurnId`), so "Read" needs no comparing of texts.
- Some models don't mark their final answer. Then it is a whole text after which no tool is used.
- Until Copilot has found a title, a session is named after the whole first message. EverTower shows its first line, shortened.
- When a turn fails, for example because a model isn't available, Copilot saves an error and no message. EverTower then keeps showing "Sent", not "Read". The reason is only in the console.
- Checked with real Copilot 1.0.129: setup command, adding, a message with line breaks, waiting for a permission, and both replies.

## Afterwards

061: OpenAI Codex.
