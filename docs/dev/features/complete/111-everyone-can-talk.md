# 111: Everyone who is employed can talk with the others

**Status:** done (EVRTWR-111-FEAT, 31 December 2026). Approved by the user for Henry, and extended by them to everyone they employ.

## The problem

- Only the liaison's role had the tools for messages. Coordinators and all others could not write to anyone, and auditors were told not to. That goes back to the time when only workers and liaisons talked to each other, and it was kept as a limit so that no agent starts work the user hasn't seen.
- Once the user had chosen lanes, everyone who came later landed in "Others" or was hidden.

## What changes

- All roles in `roles/`, the short auditors, and new roles of the user get `SendMessage` and `ListAgents`. The page says so when a role's file doesn't allow messages. Files the user has already aren't changed.
- What limits them are instructions, in the role and in the introduction: ask, answer and agree, but never give work, and a message is never the user's approval. New work still only starts with the user's click. As a helper in a workflow, a role writes to nobody.
- When someone other than a worker only talked with agents, their last words are not a message to the user (extends 110).
- pi and Copilot have no messages between agents. Roles still work there, except the liaison's, and the agent and the page are told.
- Whoever comes after the lanes were chosen gets a lane, until the user removes it. For choices from before this, everyone employed in EverTower counts as new.

## Tested with real Claude Code

- A limited role with both tools can use them without a question to the user. Without them it has neither.
- A session in the background gets the changed tools with `claude stop` and `claude respawn`, which is what EverTower does when it wakes someone. It keeps its history.
