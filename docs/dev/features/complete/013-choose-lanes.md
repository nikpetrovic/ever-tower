# 013: Choose the lanes, and "Others"

**Status:** complete, approved by the user (EVRTWR-013-FEAT, 25 December 2026)

## Why

With many agents, the lanes get too many to read. The user wants to add and remove agents from the lanes, and to have one "Others" lane for everyone without a lane, so that no message gets lost **[user]**.

```
 Choose lanes (2 of 6 + Others)
 (R) Robin L Admin ×  │ (N) Nora L News ×   │ (A)(S)+2  Others ×
     Working  ever-…  │                     │     Working  Alex, Sam
     ever-admin liai… │     ever-news liai… │     4 agents
──────────────────────┼─────────────────────┼──────────────────────
 Robin to Nora ─────────────────────────────▶
                        Nora to Sam ─────────────────────────────▶
                                              Alex to Sam
```

## Choosing lanes

- A "Choose lanes" button in Lanes view opens a list of all agents in the conversation, with ticks, and "Others" at the end. It says how many have a lane.
- × at the top of a lane removes it. The agent goes to "Others".
- At least one agent keeps a lane.
- Each conversation remembers its own choice in the browser **[call]**. At first everyone has a lane, as today.
- An agent added to EverTower later starts in "Others" when the user has already made a choice **[call]**, so that the view doesn't change by itself.

## The "Others" lane

- It is always the last lane, on the right. Removing the first agent turns it on **[call]**.
- Its head has the same three rows of fixed height: "Others"; "Working" with the names of those who work; the number of agents. Small photos show who is in it.
- A message between an agent with a lane and one without goes to or from "Others", with an arrow. The text still names the real sender and receiver.
- A message between two agents without a lane stays inside "Others", without an arrow.
- Updates and notes of agents without a lane are in "Others" too.
- Sessions of other projects also go there while it is on **[call]**. Today they have no lane of their own.
- "Others" contains only members of the open conversation **[call]**. Who is in a conversation doesn't change.

## When "Others" is off

- Messages between an agent with a lane and one without stay visible in the lane of the first, without an arrow **[call]**.
- Messages only between agents without a lane are hidden. A line at the top says how many, with a button that turns "Others" on **[call]**.
- The "To you" panel always shows everything for the user, whatever the lanes show.

## Not included

- Changing the order of the lanes by dragging. Added later in [016](016-reorder-lanes.md).
- Adding agents or repos to EverTower itself. That stays in `ever-tower.config.json`.

## Build steps

1. `src/web/lanes.ts`: from the members and the choice, work out the lanes, what goes to "Others" and what is hidden. Tests for every rule above.
2. The remembered choice per conversation, also when a stored agent no longer exists.
3. The list with ticks, × on the lanes, the head of "Others" and the line about hidden messages. Keyboard and screen reader included.
4. Browser test with more agents than fit on the screen; check in the preview; README.
