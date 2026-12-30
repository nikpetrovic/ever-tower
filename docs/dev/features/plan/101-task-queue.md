# A task queue, and someone who is always free to talk

**Status:** approved on 30 December 2026

## The problem

The worker is also the one the user talks to. While it builds, new ideas and questions have to wait.

## The idea

- **A coordinator** talks with the user, also through Signal: ideas, features, specifications, and how things are going. It never builds, so it is free almost all the time.
- **A queue for each project** holds the tasks. The project's worker gets the next one when the current one is finished.

## The coordinator

- One for all projects the user chooses, not one per project. A new included role, "coordinator".
- Runs in a folder of its own in `data`, reads the projects, and can't change them.
- Writes a task with a title, the goal, what isn't part of it, and how to tell that it is done. EverTower saves it.
- Knows the state of the queue and what the workers reported last, so "how far is it?" needs no interruption.
- Costs nothing while waiting. Each message costs tokens, like with everyone.

## A task

| State | Meaning |
|---|---|
| Draft | written by the coordinator, or requested by another project |
| Waiting | approved by the user, in the queue |
| In progress | the worker has it |
| Needs you | the worker has a question or wants an approval |
| Done | with the worker's summary |

- **Only the user moves a draft into the queue**, with a button in EverTower. An agent can't.
- The order can be changed. "Next" puts a task first, but never interrupts the worker.
- The worker gets one task at a time, and the next only when it is free and has no open question to the user.
- A task runs through the project's workflow (099), or another one chosen for it, before it counts as done.

## A limit in Claude Code

A task arrives there like a message from another session. The worker can start on it, but its rules may ask for the user's own word in its session for some steps, such as merging. The task then shows "Needs you". EverTower doesn't work around this.

## To find out first

- Can EverTower save a task that the coordinator writes, reliably and in all three tools?
- How far does a worker in Claude Code get with a task from the queue before it needs the user?
- Whether a draft may be approved with a word in Signal. That is less safe than the button, so it isn't part of this plan.

## Not included

- Several workers for one project at the same time.
- Tasks at fixed times.

## Order of building

1. 099 workflows and helpers
2. 101 queue and coordinator
3. 100 connected projects, which uses both
