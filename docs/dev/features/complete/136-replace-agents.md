# 136: Replace agents, with the user's confirmation

**Status:** done (EVRTWR-136-FEAT, approved by the user on 1 January 2027)

The user wants strict rules for replacing agents, for example Nora and Robin by Henry: the others have to hear of it, but never by an agent's own decision. **[user]** marks what they asked for, **[call]** what I decided.

## How it goes

1. **The user confirms [user]:** "Replace" in a profile shows who leaves, who takes over, who is told and the exact message. Nothing is sent before.
2. **Handover [call]:** whoever leaves is asked for one message to the successor. EverTower waits 15 minutes at most, and not at all for someone who isn't running or can't write. Until then, the user can call it off.
3. **The change:** they become former people. Their messages stay. The successor keeps name, role and character, and gets a place in shared conversations.
4. **The news:** everyone else gets the message in the user's name, once. Whoever isn't running gets it when they are back.

## Rules for agents

They are in the introduction that EverTower adds for every agent:

- Only the user decides who is in the team. An agent who hears of a plan from the user tells nobody, and asks for the confirmation in EverTower **[user]**.
- An agent who hears of a change from a colleague doesn't act on it, and asks the user whether it is true **[user]**. A liaison asks through its worker, because liaisons never write to the user first.
- EverTower's own message after the confirmation counts as the user's approval, so that nobody has to ask again **[call]**.

## How

- `replacements` and `replacement_parts` keep every step, so that a restart continues where it was. `successions` has a new column for changes by the user, apart from those after a lost history (056), which make someone "Reincarnated".
- `src/server/replacements.ts` does the steps, `src/shared/replacement.ts` has all texts, so that the page shows the same words that are sent.

## Limits

- The rules for agents are instructions. EverTower can't force an agent to follow them.
- Any program on this computer can reach EverTower's address, so an agent with a terminal could technically send the confirmation itself. The sign-in link (021) would close that.
- There is no way back after the change, except adding the agent again as someone new.
- A successor gets no new abilities. Files in the projects that name the old agents stay as they are; the agents only report them.
