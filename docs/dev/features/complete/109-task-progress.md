# 109: How far a task is

**Status:** done (EVRTWR-109-FEAT, 31 December 2026)

## The problem

- The Tasks window is hard to read, and doesn't show how far a task is.
- The tasks a coordinator writes appear in the conversation as raw text in a console font, which runs out of the message.

## What changes

- **Steps:** with each task, EverTower asks the worker to write down three to eight steps in a block called `steps`, and to repeat it whenever one is done. Helpers of the workflow are steps of their own. EverTower reads the block from the session's file while the worker goes on, in Claude Code, pi and Copilot.
- **Tasks window:** each task shows its worker, its state, a bar with the percentage, and each step in a box. A request shows its tasks as boxes in their order.
- **Menu:** a small bar for each task that a worker has at the moment. A click opens it.
- **Conversations:** a task is a card, and steps are a list. Long lines in any block of code wrap.
- **Coordinator:** gets the finished steps, the current one and when they were updated, so they can answer "how far is it?".

## Decisions

Several come from Henry, the coordinator, whom the user asked to be involved.

- The percentage counts ticked steps. An agent's guess can stay at 90% for hours.
- 100% only when the task is done. Ticked steps alone don't mean that the result is there.
- Waiting for the user is a state of its own, and what the user has to do is no step.
- When steps are added, the page says so, because the percentage drops.
- A request shows "1 of 2 tasks done" and no common percentage, because tasks differ in size.
- Without steps, the bar shows no percentage.
- The steps are the worker's word. EverTower doesn't check them.

## What was tested

- Real workers in Claude Code and pi, in throwaway folders: both wrote the steps first, ticked them one by one, and finished the task.
- A browser test in which a session's file grows while the page is open.
- Not tried: a real worker in Copilot, long tasks, and a workflow with real helpers.
