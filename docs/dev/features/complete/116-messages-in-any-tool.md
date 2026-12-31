# 116: Messages between agents in any tool

**Status:** done (EVRTWR-116-FEAT, 31 December 2026)

## The problem

Agents in pi and GitHub Copilot can't write to other agents, and agents in Claude Code can't write to them. EverTower uses the messages that Claude Code has built in, and those only reach other Claude Code sessions. This was a gap, not a decision about security.

## What the user gets

- Everyone who is employed can write to everyone else who is employed and running, in Claude Code, pi and Copilot, as far as their role allows messages.
- Every such message is in "Everything" and in the lanes, like messages between agents today.
- **Pause messages between agents**: one switch in the menu that stops the messages EverTower delivers.

- **"Please ask Sam" works in a 1:1 chat.** The user can tell an agent there to ask someone who isn't in the conversation. The agent asks them directly and brings the answer back to that chat. The exchange between the two is in "Everything". Today such an agent only says that it can't send messages. This has to work from each of the three tools. If the role doesn't allow messages, or the session is from before the change, the page says so and what to do.

## How it works

1. The agent uses the tool `send_message` with a colleague's name and the text.
2. EverTower fetches the message from the add-on of that session. The connection shows which session it is, so nobody can write in someone else's name.
3. EverTower checks the rules below, saves the message and delivers it the way it delivers the user's messages now.
4. The agent learns whether it was delivered, and if not, why.

| Tool | Where `send_message` comes from |
|---|---|
| pi | EverTower's add-on, which is there already |
| Copilot | EverTower's add-on, which is there already |
| Claude Code | a small MCP server from EverTower, added by `npm run setup` |

Between two agents in Claude Code everything stays as it is. That also works while EverTower is stopped.

## Security

The main risk: an agent takes in something harmful, for example from a web page, and passes it on. **pi never asks before it acts**, so there it could be carried out at once.

- **The sender is certain** and is written by EverTower, not by the agent. The agent's own text is set apart, so it can't pretend to be the user or EverTower.
- **It says every time** that this is from a colleague, is not the user's approval, and is not new work. New work still only starts with the user's click.
- **A lock in pi.** While pi works on a message from a colleague, EverTower's add-on only allows reading and answering. Changing files, running commands and all other tools are blocked, until the user writes again. The add-on checks every call, so the agent can't get around it.
- **Claude Code and Copilot** keep asking the user for permission as they are set up now. EverTower doesn't change that.
- **Only employed agents whose role allows messages.** Candidates and helpers can neither send nor receive.
- **A limit for each pair of agents**, 20 messages an hour. After that EverTower stops delivering between them and tells the user. This prevents endless conversations that cost money.
- **Recognised secrets are removed** before a message is delivered.
- **Nobody is woken or started** by a colleague's message. It is kept until the other one is back (see 117), and the sender is told so.
- Nothing listens on the network. As now, there are only socket files that this user alone can open.

What remains:

- In Claude Code and Copilot, "not an approval, not new work" is an instruction, not a lock. What really limits an agent there are the tools of its role and the permissions the user has given.
- The lock in pi ends with the user's next message. An agent could still bring up later what a colleague wrote.
- The user's own `safe-guard.ts` in pi asks before many risky commands, such as deleting and installing. It stays as it is and works next to the lock. It isn't part of EverTower, so other computers may not have it, and it doesn't cover everything.
- A message becomes known to the AI provider of whoever receives it. On a company computer, the agents there should only use providers the company allows.

## What changes on the computer

- `npm run setup` adds one entry for EverTower's MCP server to Claude Code's settings for this user. It says so, doesn't replace an entry that is there, and can be undone. This is new: until now it only added links to roles there.
- It updates both add-ons. Open sessions have to be restarted once.
- The roles that come with EverTower allow the new tool. The user's own role files aren't changed. The page says what to add.

## Tested before this plan, with real sessions in throwaway folders

| | Claude Code | Copilot 1.0.129 |
|---|---|---|
| An added tool can be used | yes | yes |
| A role without the tool doesn't get it | yes | yes |
| EverTower knows which session sends | yes, by its session ID | yes, by its connection |

In pi, EverTower's add-on has offered a tool of its own since the helpers.

## Tested while building, with real sessions and a separate EverTower

- pi asked Copilot because the user said so in a 1:1 chat, Copilot answered, and pi told the user in that chat. Copilot did the same with pi. Claude Code wrote to pi. Writing *to* Claude Code uses the way the user's own messages take, and was only tested with the stand-in.
- One role file works for Claude Code and Copilot. Each ignores the other's name for the tool.
- The lock in pi begins with the colleague's message and ends with the user's next one.
- Claude Code asks the user before the first use. EverTower doesn't change permissions, so the setup and README say to choose "don't ask again".

## Added after the security review

- A pi session with an older add-on, which doesn't know the lock, gets no colleague's message. It waits.
- `disallowedTools` in a role counts too.
- The helper that delivers into Claude Code can change a text. If the note about the sender is gone, or the message went to someone else, EverTower pauses all messages between agents and warns the user.

## Known limits

- Copilot has no lock like pi: it asks the user itself, unless the user has started it with permission for everything.
- A helper that an agent starts inside its own Claude Code session shares that session's MCP server. It would write in the name of the agent who started it.
- The lists of what someone "can't write yet" are only as new as EverTower's last look at the open sessions.

## Order

1. pi and Copilot, in both directions, and what arrives in Claude Code
2. Claude Code to pi and Copilot, with the setup
3. The switch, the limit, README, installation guide and AGENTS.md
