# 073: Choose from the phone whom to talk to

**Status:** done (EVRTWR-073-FEAT), approved by the user on 30 December 2026

## Why

Signal is in one conversation at a time, and only the EverTower UI can change that. Away from the computer, the user can only reach the agents who are already in it. The user wants to write "I want to talk with Nora and Robin" and have it arranged.

## Who arranges it

EverTower itself, not an agent. It is immediate, costs nothing, works when no agent runs, and nobody passes on the user's words: an agent that relays them could change them, and agents in pi and Copilot take messages from the user as approval.

## What the user writes on the phone

| Message | What happens |
|---|---|
| `Talk to Nora and Robin`, also `I want to talk with …`, `Can I talk to …` | Signal moves to the conversation with exactly these people. If there is none, EverTower creates it. |
| `Back` | Signal returns to the conversation before. |
| `Who is here?` | Who is in this conversation, and who else can be reached. |

The phone gets an answer each time, for example: "You are now talking with Nora L News and Robin L Admin."

## Rules

- It counts only when the **whole** message is such a sentence with names EverTower knows. "Talk to Nora about the feeds" is a normal message and goes to the agents as before.
- First names are enough when they are unique. With an unknown or ambiguous name, nothing moves and nobody gets the message; the phone is told which names there are.
- These messages never go to an agent.
- What was written before the request still goes to the old conversation, never to the new one, so a "yes" can't end up with someone else. Only the phone's own clock counts for that.
- Nothing that was said in the new conversation before Signal really moved goes to the phone, also when the request arrives late.
- A reply to an agent's message is always for that agent, never a request.
- Messages of the new conversation then leave the computer through Signal, as when it is chosen in the UI. Former people and candidates can't be chosen.
- Only the connected phone can do this.

## Also in this plan

- Texts say "in EverTower" instead of "on the Mac", because other operating systems will come.

## Tests

Sentences that count and that don't, unknown and ambiguous names, an existing and a new conversation, going back, a "yes" sent just before the move, a disconnected phone; one browser test with the stand-in for Signal.
