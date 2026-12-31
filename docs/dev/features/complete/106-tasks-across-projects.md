# 106: One request for several projects

**Status:** done (EVRTWR-106-FEAT, 31 December 2026)

## The problem

The coordinator (101) writes a separate task for each project, and the user queues each one. The tasks don't know each other: the app's worker can start before the backend's is finished, and doesn't get its result.

Example from the user: find a sports API with generous free requests, store the data on the backend (ever-admin), and show it in the mobile app (ever-news).

## The idea

The coordinator writes one **request** with a task for each project, and says which task needs which.

- **One approval:** the user sees all tasks of the request together and clicks "Start all" once. Nothing starts before that.
- **Order:** a task that needs another one waits until that one is done. Tasks that don't need each other run at the same time, each in its own project.
- **Handover:** the next worker gets the result of the task before with its own task.
- **Stop for the user:** a task can be marked "show me the result first". The tasks after it start only when the user agrees. The coordinator marks research that leads to a choice this way.
- **Helpers:** each worker uses the helpers of its project's workflow, such as a researcher, as today.
- **The coordinator sees the progress** of the whole request, and can answer "how far is it?".

## Limits

- The coordinator suggests and splits, but doesn't start work itself. Only the user's click does.
- When a task needs the user or fails, those after it wait.
- A result is passed on as information, never as an approval.
- A request that needs itself in a circle, or a project without a worker, can't be started. The window says why.

## What was tested

- **Real, in throwaway folders:** a coordinator in Claude Code wrote a request with three tasks for two projects in the right form. A worker in Claude Code compared two APIs, the queue stopped for the decision, the same worker followed it, and a worker in pi used that result.
- **With stand-ins:** a task that needs the user, a restart in between, a circle, an unknown task or project, tasks at the same time, and a request that changed while it was shown.
- Not tried: a worker in Copilot, long tasks, and a coordinator employed in the real EverTower.

## Decisions

- A result is handed over as a quote, marked as information. Only the user's decision is passed on as the user's words.
- One task of a request can't be started alone, and one that others need can't be deleted alone.
- The user can't put a request together by hand yet. The coordinator writes it, and each task can be edited.
